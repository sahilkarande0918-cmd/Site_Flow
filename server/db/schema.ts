import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  Discipline,
  Priority,
  ProjectSettings,
  RevisionStatus,
  RfiStatus,
  Role,
  Status,
  TemplateKey,
  UserPrefs,
  NotificationGroup,
} from "@/lib/domain";

// Every tenant-owned row carries org_id. Composite foreign keys (project_id, org_id) and
// (work_item_id, project_id) make cross-tenant relationships impossible at the database level.
// Triggers in drizzle/0001_integrity.sql keep locked revisions, transmittals and audit rows immutable.

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => ts("created_at").notNull().defaultNow();

export const organisations = pgTable("organisations", {
  id: id(),
  name: text("name").notNull(),
  logo: text("logo"), // small data URL, used in the header and on reports
  isDemo: boolean("is_demo").notNull().default(false),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  createdAt: created(),
});

export const users = pgTable(
  "users",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    prefs: jsonb("prefs").$type<UserPrefs>().notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: created(),
  },
  (t) => [unique().on(t.orgId, t.email), unique("users_id_org").on(t.id, t.orgId)],
);

export const projects = pgTable(
  "projects",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    location: text("location").notNull().default(""),
    kind: text("kind").notNull().default(""),
    phase: text("phase").notNull().default(""),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    settings: jsonb("settings").$type<ProjectSettings>().notNull(),
    // Row-locked counters for human-readable numbers.
    workItemSeq: integer("work_item_seq").notNull().default(0),
    rfiSeq: integer("rfi_seq").notNull().default(0),
    transmittalSeq: integer("transmittal_seq").notNull().default(0),
    meetingSeq: integer("meeting_seq").notNull().default(0),
    createdAt: created(),
  },
  (t) => [unique().on(t.orgId, t.code), unique("projects_id_org").on(t.id, t.orgId)],
);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id").notNull(),
    orgId: uuid("org_id").notNull(),
    role: text("role").$type<Role>().notNull(),
    createdAt: created(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.userId] }),
    foreignKey({ columns: [t.projectId, t.orgId], foreignColumns: [projects.id, projects.orgId] }).onDelete("cascade"),
    foreignKey({ columns: [t.userId, t.orgId], foreignColumns: [users.id, users.orgId] }).onDelete("cascade"),
    index().on(t.userId),
  ],
);

export const workPackages = pgTable(
  "work_packages",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    discipline: text("discipline").$type<Discipline>().notNull(),
  },
  (t) => [unique().on(t.projectId, t.code)],
);

export const workItems = pgTable(
  "work_items",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    projectId: uuid("project_id").notNull(),
    code: text("code").notNull(), // WI-0042
    drawingNumber: text("drawing_number"), // null for coordination tasks
    title: text("title").notNull(),
    tower: text("tower").notNull().default(""),
    floor: text("floor").notNull().default(""),
    discipline: text("discipline").$type<Discipline>().notNull(),
    service: text("service"), // EL, PL, ME for MEP
    workPackageId: uuid("work_package_id").references(() => workPackages.id, { onDelete: "set null" }),
    drawingType: text("drawing_type").notNull().default(""),
    template: text("template").$type<TemplateKey>().notNull(),
    status: text("status").$type<Status>().notNull().default("draft"),
    resumeStatus: text("resume_status").$type<Status>(), // where to return after hold / waiting for information
    priority: text("priority").$type<Priority>().notNull().default("normal"),
    assigneeId: uuid("assignee_id").references(() => users.id), // who prepares it
    reviewerId: uuid("reviewer_id").references(() => users.id), // who reviews it
    ownerId: uuid("owner_id").references(() => users.id), // who must act now
    ownerSince: ts("owner_since").notNull().defaultNow(),
    stageSince: ts("stage_since").notNull().defaultNow(),
    startDate: date("start_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    delayReason: text("delay_reason"),
    progress: integer("progress").notNull().default(0),
    latestRevision: integer("latest_revision"), // highest revision number with a file or draft
    releasedRevisionId: uuid("released_revision_id"), // currently controlled revision on site
    sharedForDesignAt: ts("shared_for_design_at"), // released to consultants as a design reference
    executionHold: boolean("execution_hold").notNull().default(false),
    submittedAt: ts("submitted_at"),
    approvedAt: ts("approved_at"),
    completedAt: ts("completed_at"),
    version: integer("version").notNull().default(1), // optimistic concurrency
    createdById: uuid("created_by_id").references(() => users.id),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.projectId, t.orgId], foreignColumns: [projects.id, projects.orgId] }).onDelete("cascade"),
    unique("work_items_id_project").on(t.id, t.projectId),
    unique("work_items_code").on(t.projectId, t.code),
    uniqueIndex("work_items_drawing_number").on(t.projectId, sql`lower(${t.drawingNumber})`),
    index("work_items_status").on(t.projectId, t.status),
    index("work_items_owner").on(t.projectId, t.ownerId, t.status),
    index("work_items_due").on(t.projectId, t.dueDate),
    index("work_items_owner_since").on(t.projectId, t.ownerSince),
    index("work_items_discipline").on(t.projectId, t.discipline),
    index("work_items_search").using(
      "gin",
      sql`(coalesce(${t.drawingNumber}, '') || ' ' || ${t.code} || ' ' || ${t.title}) gin_trgm_ops`,
    ),
  ],
);

export const dependencies = pgTable(
  "work_item_dependencies",
  {
    workItemId: uuid("work_item_id").notNull(),
    dependsOnId: uuid("depends_on_id").notNull(),
    projectId: uuid("project_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workItemId, t.dependsOnId] }),
    foreignKey({
      name: "dependency_item_fk",
      columns: [t.workItemId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    foreignKey({
      name: "dependency_upstream_fk",
      columns: [t.dependsOnId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    index().on(t.dependsOnId),
    index().on(t.projectId),
  ],
);

export const files = pgTable(
  "files",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    projectId: uuid("project_id").notNull(),
    workItemId: uuid("work_item_id"),
    rfiId: uuid("rfi_id").references((): AnyPgColumn => rfis.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"revision" | "controlled" | "attachment" | "rfi_photo" | "site_photo">().notNull(),
    name: text("name").notNull(),
    ext: text("ext").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    sha256: text("sha256"),
    storageKey: text("storage_key").notNull(),
    status: text("status").$type<"pending" | "ready" | "rejected">().notNull().default("pending"),
    scan: text("scan").$type<"not_scanned" | "clean" | "infected">().notNull().default("not_scanned"),
    uploadedById: uuid("uploaded_by_id").references(() => users.id),
    createdAt: created(),
  },
  (t) => [
    foreignKey({ columns: [t.projectId, t.orgId], foreignColumns: [projects.id, projects.orgId] }).onDelete("cascade"),
    foreignKey({
      name: "file_item_fk",
      columns: [t.workItemId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    index().on(t.workItemId),
    index().on(t.rfiId),
    index("files_hash").on(t.projectId, t.sha256),
    index("files_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`),
  ],
);

export const revisions = pgTable(
  "drawing_revisions",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    projectId: uuid("project_id").notNull(),
    workItemId: uuid("work_item_id").notNull(),
    number: integer("number").notNull(),
    status: text("status").$type<RevisionStatus>().notNull().default("draft"),
    fileId: uuid("file_id").references(() => files.id),
    sha256: text("sha256"),
    notes: text("notes").notNull().default(""),
    checklist: jsonb("checklist").$type<boolean[]>().notNull().default([]),
    uploadedById: uuid("uploaded_by_id").references(() => users.id),
    uploadedAt: ts("uploaded_at"),
    submittedAt: ts("submitted_at"),
    decidedAt: ts("decided_at"),
    approvedById: uuid("approved_by_id").references(() => users.id),
    approvedAt: ts("approved_at"),
    lockedAt: ts("locked_at"),
    controlledFileId: uuid("controlled_file_id").references(() => files.id),
    verifyToken: text("verify_token").unique(),
    issuedAt: ts("issued_at"),
    supersededAt: ts("superseded_at"),
    createdAt: created(),
  },
  (t) => [
    foreignKey({
      name: "revision_item_fk",
      columns: [t.workItemId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    unique("revision_number").on(t.workItemId, t.number),
    index().on(t.projectId, t.status),
  ],
);

/** One row per decision. The unique constraint makes a duplicate approval impossible. */
export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => revisions.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // technical, extra:<role>, pm_signoff
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    remarks: text("remarks").notNull().default(""),
    createdAt: created(),
  },
  (t) => [unique("approval_once").on(t.revisionId, t.kind)],
);

/** A drawing or task passed to someone who must acknowledge it. Reference handoffs also grant view access. */
export const handoffs = pgTable(
  "handoffs",
  {
    id: id(),
    projectId: uuid("project_id").notNull(),
    workItemId: uuid("work_item_id").notNull(),
    revisionId: uuid("revision_id").references(() => revisions.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"assignment" | "reference">().notNull(),
    fromId: uuid("from_id").references(() => users.id),
    toId: uuid("to_id")
      .notNull()
      .references(() => users.id),
    note: text("note").notNull().default(""),
    sentAt: ts("sent_at").notNull().defaultNow(),
    acknowledgedAt: ts("acknowledged_at"),
    cancelledAt: ts("cancelled_at"),
  },
  (t) => [
    foreignKey({
      name: "handoff_item_fk",
      columns: [t.workItemId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    index().on(t.workItemId),
    index().on(t.projectId, t.toId),
  ],
);

/** Review comments (revision_id set, optional annotation) and site-query messages (rfi_id set). */
export const comments = pgTable(
  "comments",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    workItemId: uuid("work_item_id"),
    revisionId: uuid("revision_id").references(() => revisions.id, { onDelete: "cascade" }),
    rfiId: uuid("rfi_id").references((): AnyPgColumn => rfis.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => comments.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    page: integer("page"),
    // Coordinates are fractions (0..1) of the page so they survive zoom and screen size.
    shape: jsonb("shape").$type<{ type: "pin" | "rect"; x: number; y: number; w?: number; h?: number }>(),
    resolvedAt: ts("resolved_at"),
    resolvedById: uuid("resolved_by_id").references(() => users.id),
    createdAt: created(),
  },
  (t) => [
    foreignKey({
      name: "comment_item_fk",
      columns: [t.workItemId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    index().on(t.revisionId),
    index().on(t.rfiId),
    index().on(t.workItemId),
  ],
);

export const transmittals = pgTable(
  "transmittals",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    projectId: uuid("project_id").notNull(),
    number: text("number").notNull(), // TR-0001
    purpose: text("purpose").notNull(),
    notes: text("notes").notNull().default(""),
    issuedById: uuid("issued_by_id")
      .notNull()
      .references(() => users.id),
    issuedAt: ts("issued_at").notNull().defaultNow(),
    verifyToken: text("verify_token").notNull().unique(),
  },
  (t) => [
    foreignKey({ columns: [t.projectId, t.orgId], foreignColumns: [projects.id, projects.orgId] }).onDelete("cascade"),
    unique().on(t.projectId, t.number),
    index().on(t.projectId, t.issuedAt),
  ],
);
export const transmittalItems = pgTable(
  "transmittal_items",
  {
    transmittalId: uuid("transmittal_id")
      .notNull()
      .references(() => transmittals.id, { onDelete: "cascade" }),
    workItemId: uuid("work_item_id")
      .notNull()
      .references(() => workItems.id, { onDelete: "cascade" }),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => revisions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.transmittalId, t.revisionId] }), index().on(t.workItemId), index().on(t.revisionId)],
);
export const transmittalRecipients = pgTable(
  "transmittal_recipients",
  {
    transmittalId: uuid("transmittal_id")
      .notNull()
      .references(() => transmittals.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    acknowledgedAt: ts("acknowledged_at"),
  },
  (t) => [primaryKey({ columns: [t.transmittalId, t.userId] }), index().on(t.userId)],
);

export const rfis = pgTable(
  "rfis",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    projectId: uuid("project_id").notNull(),
    number: text("number").notNull(), // RFI-0001
    workItemId: uuid("work_item_id"),
    revisionId: uuid("revision_id").references(() => revisions.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    description: text("description").notNull(),
    location: text("location").notNull().default(""),
    floor: text("floor").notNull().default(""),
    priority: text("priority").$type<Priority>().notNull().default("normal"),
    status: text("status").$type<RfiStatus>().notNull().default("open"),
    raisedById: uuid("raised_by_id")
      .notNull()
      .references(() => users.id),
    assigneeId: uuid("assignee_id").references(() => users.id),
    dueDate: date("due_date", { mode: "string" }),
    response: text("response"),
    respondedAt: ts("responded_at"),
    resolution: text("resolution"),
    revisionRequired: boolean("revision_required").notNull().default(false),
    closedAt: ts("closed_at"),
    version: integer("version").notNull().default(1),
    createdAt: created(),
  },
  (t) => [
    foreignKey({ columns: [t.projectId, t.orgId], foreignColumns: [projects.id, projects.orgId] }).onDelete("cascade"),
    foreignKey({
      name: "rfi_item_fk",
      columns: [t.workItemId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    unique().on(t.projectId, t.number),
    index().on(t.projectId, t.status),
    index().on(t.workItemId),
  ],
);

export const revisionRequests = pgTable(
  "revision_requests",
  {
    id: id(),
    projectId: uuid("project_id").notNull(),
    workItemId: uuid("work_item_id").notNull(),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => revisions.id, { onDelete: "cascade" }),
    rfiId: uuid("rfi_id").references(() => rfis.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    status: text("status").$type<"pending" | "authorised" | "rejected">().notNull().default("pending"),
    requestedById: uuid("requested_by_id")
      .notNull()
      .references(() => users.id),
    decidedById: uuid("decided_by_id").references(() => users.id),
    decidedAt: ts("decided_at"),
    decisionNote: text("decision_note").notNull().default(""),
    newRevisionId: uuid("new_revision_id").references(() => revisions.id, { onDelete: "cascade" }),
    createdAt: created(),
  },
  (t) => [
    foreignKey({
      name: "revision_request_item_fk",
      columns: [t.workItemId, t.projectId],
      foreignColumns: [workItems.id, workItems.projectId],
    }).onDelete("cascade"),
    index().on(t.projectId, t.status),
    uniqueIndex("one_pending_request").on(t.workItemId).where(sql`status = 'pending'`),
  ],
);

export type AgendaSection = {
  key: string;
  title: string;
  items: { text: string; link?: string }[];
};
export const meetings = pgTable(
  "meetings",
  {
    id: id(),
    orgId: uuid("org_id").notNull(),
    projectId: uuid("project_id").notNull(),
    number: text("number").notNull(), // MOM-0001
    title: text("title").notNull(),
    scheduledAt: ts("scheduled_at").notNull(),
    location: text("location").notNull().default(""),
    status: text("status").$type<"scheduled" | "completed" | "cancelled">().notNull().default("scheduled"),
    agenda: jsonb("agenda").$type<AgendaSection[]>().notNull().default([]),
    agendaAt: ts("agenda_at"),
    agendaEdited: boolean("agenda_edited").notNull().default(false),
    notes: text("notes").notNull().default(""),
    createdAt: created(),
  },
  (t) => [
    foreignKey({ columns: [t.projectId, t.orgId], foreignColumns: [projects.id, projects.orgId] }).onDelete("cascade"),
    unique().on(t.projectId, t.number),
    index().on(t.projectId, t.scheduledAt),
  ],
);
export const meetingEntries = pgTable(
  "meeting_entries",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    meetingId: uuid("meeting_id")
      .notNull()
      .references(() => meetings.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"decision" | "action">().notNull(),
    body: text("body").notNull(),
    ownerId: uuid("owner_id").references(() => users.id),
    dueDate: date("due_date", { mode: "string" }),
    doneAt: ts("done_at"),
    workItemId: uuid("work_item_id").references(() => workItems.id, { onDelete: "set null" }),
    rfiId: uuid("rfi_id").references(() => rfis.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [index().on(t.meetingId), index().on(t.projectId, t.doneAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    group: text("group").$type<NotificationGroup>().notNull(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link").notNull().default("/"),
    workItemId: uuid("work_item_id").references(() => workItems.id, { onDelete: "cascade" }),
    /** A reminder with the same key is stored once, however often the scheduler runs. */
    dedupeKey: text("dedupe_key").notNull(),
    automated: boolean("automated").notNull().default(false),
    emailState: text("email_state").$type<"pending" | "digest" | "none" | "queued">().notNull().default("pending"),
    deliveryId: uuid("delivery_id").references((): AnyPgColumn => deliveries.id, { onDelete: "set null" }),
    readAt: ts("read_at"),
    createdAt: created(),
  },
  (t) => [
    unique("notification_dedupe").on(t.userId, t.dedupeKey),
    index("notifications_inbox").on(t.userId, t.createdAt),
    index("notifications_unread").on(t.userId).where(sql`read_at is null`),
    index("notifications_email").on(t.projectId, t.emailState).where(sql`email_state in ('pending', 'digest')`),
  ],
);

/** Outbox and delivery log for every channel outside the app. */
export const deliveries = pgTable(
  "notification_deliveries",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channel: text("channel").$type<"email" | "sms" | "whatsapp">().notNull(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(), // plain text; HTML is derived when sending
    status: text("status")
      .$type<"pending" | "sending" | "sent" | "captured" | "simulated" | "failed">()
      .notNull()
      .default("pending"),
    provider: text("provider"),
    providerRef: text("provider_ref"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
    lastError: text("last_error"),
    sentAt: ts("sent_at"),
    createdAt: created(),
  },
  (t) => [index("deliveries_due").on(t.status, t.nextAttemptAt), index().on(t.projectId, t.createdAt)],
);

export const jobs = pgTable(
  "automation_jobs",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    workItemId: uuid("work_item_id").references(() => workItems.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, string | number>>().notNull().default({}),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    runAt: ts("run_at").notNull(),
    status: text("status")
      .$type<"pending" | "running" | "done" | "skipped" | "failed" | "cancelled">()
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    leaseUntil: ts("lease_until"),
    result: text("result"),
    lastError: text("last_error"),
    finishedAt: ts("finished_at"),
    createdAt: created(),
  },
  (t) => [
    index("jobs_due").on(t.runAt).where(sql`status in ('pending', 'running')`),
    index().on(t.projectId, t.status),
    index().on(t.workItemId),
  ],
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: id(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }), // null = scheduler, all projects
    trigger: text("trigger").$type<"scheduler" | "demo">().notNull(),
    stats: jsonb("stats").$type<Record<string, number>>().notNull().default({}),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [index().on(t.startedAt)],
);

/** Append-only history. Workflow transitions fill the from/to columns; other actions use before/after. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organisations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id"), // null = system
    action: text("action").notNull(),
    resource: text("resource").notNull(),
    resourceId: text("resource_id"),
    workItemId: uuid("work_item_id"),
    revisionId: uuid("revision_id"),
    fromStatus: text("from_status").$type<Status>(),
    toStatus: text("to_status").$type<Status>(),
    prevOwnerId: uuid("prev_owner_id"),
    nextOwnerId: uuid("next_owner_id"),
    dwellSeconds: integer("dwell_seconds"), // time spent in from_status
    dueDate: date("due_date", { mode: "string" }),
    reason: text("reason"),
    before: jsonb("before"),
    after: jsonb("after"),
    createdAt: created(),
  },
  (t) => [
    index("audit_item").on(t.workItemId, t.createdAt),
    index("audit_project").on(t.projectId, t.createdAt),
    index("audit_action").on(t.projectId, t.action, t.createdAt),
  ],
);

export const savedViews = pgTable(
  "saved_views",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    query: text("query").notNull(),
    createdAt: created(),
  },
  (t) => [unique().on(t.userId, t.projectId, t.name)],
);

export type ImportIssue = { row: number; level: "error" | "warning"; message: string };
export const importBatches = pgTable("import_batches", {
  id: id(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  total: integer("total").notNull(),
  created: integer("created").notNull(),
  skipped: integer("skipped").notNull(),
  issues: jsonb("issues").$type<ImportIssue[]>().notNull(),
  createdAt: created(),
});

export const reportRuns = pgTable(
  "report_runs",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    format: text("format").notNull(),
    params: jsonb("params").$type<Record<string, string>>().notNull().default({}),
    rows: integer("rows").notNull(),
    durationMs: integer("duration_ms").notNull(),
    createdAt: created(),
  },
  (t) => [index().on(t.projectId, t.createdAt)],
);

export const aiUsage = pgTable(
  "ai_usage_logs",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    feature: text("feature").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull().default(""),
    outcome: text("outcome").$type<"ok" | "cached" | "fallback" | "error">().notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    error: text("error"),
    createdAt: created(),
  },
  (t) => [index().on(t.projectId, t.createdAt)],
);
export const aiCache = pgTable("ai_cache", {
  key: text("key").primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(), // bucket:subject:window
  count: integer("count").notNull().default(1),
  expiresAt: ts("expires_at").notNull(),
});

export type WorkItem = typeof workItems.$inferSelect;
export type Revision = typeof revisions.$inferSelect;
export type FileRow = typeof files.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Rfi = typeof rfis.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type Delivery = typeof deliveries.$inferSelect;

/** Messages from the public contact form. They belong to no organisation and are read with: npm run enquiries */
export const enquiries = pgTable("enquiries", {
  id: id(),
  name: text("name").notNull(),
  company: text("company").notNull().default(""),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(""),
  message: text("message").notNull(),
  emailedAt: ts("emailed_at"),
  createdAt: created(),
});
