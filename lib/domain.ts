// Shared vocabulary. Safe to import from client and server.

export const ROLES = ["pm", "architect", "structural", "mep", "contractor"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = {
  pm: "Project Manager",
  architect: "Architect",
  structural: "Structural Consultant",
  mep: "MEP Engineer",
  contractor: "Contractor",
};
export const ROLE_SHORT: Record<Role, string> = {
  pm: "PM",
  architect: "Architect",
  structural: "Structural",
  mep: "MEP",
  contractor: "Contractor",
};

export const DISCIPLINES = ["ARC", "STR", "MEP"] as const;
export type Discipline = (typeof DISCIPLINES)[number];
export const DISCIPLINE_LABEL: Record<Discipline, string> = {
  ARC: "Architecture",
  STR: "Structural",
  MEP: "MEP services",
};
export const DISCIPLINE_ROLE: Record<Discipline, Role> = { ARC: "architect", STR: "structural", MEP: "mep" };
export const SERVICES = { EL: "Electrical", PL: "Plumbing", ME: "Mechanical" } as const;
export type Service = keyof typeof SERVICES;

export const STATUSES = [
  "draft",
  "awaiting_ack",
  "assigned",
  "in_progress",
  "waiting_info",
  "awaiting_review",
  "under_review",
  "changes_requested",
  "resubmitted",
  "approved",
  "final_locked",
  "awaiting_issue",
  "issued",
  "execution",
  "completed",
  "on_hold",
  "cancelled",
] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  draft: "Draft",
  awaiting_ack: "Awaiting acknowledgement",
  assigned: "Assigned, not started",
  in_progress: "In progress",
  waiting_info: "Waiting for information",
  awaiting_review: "Awaiting review",
  under_review: "Under review",
  changes_requested: "Changes requested",
  resubmitted: "Resubmitted",
  approved: "Approved, more sign-offs due",
  final_locked: "Final, locked",
  awaiting_issue: "Awaiting issue",
  issued: "Issued to site",
  execution: "Execution in progress",
  completed: "Completed",
  on_hold: "On hold",
  cancelled: "Cancelled",
};

/** Work that has not yet been technically approved. Only these can be overdue. */
export const OPEN_DESIGN: Status[] = [
  "draft",
  "awaiting_ack",
  "assigned",
  "in_progress",
  "waiting_info",
  "awaiting_review",
  "under_review",
  "changes_requested",
  "resubmitted",
];
export const IN_REVIEW: Status[] = ["awaiting_review", "under_review", "resubmitted"];
export const APPROVED_OR_LATER: Status[] = ["final_locked", "awaiting_issue", "issued", "execution", "completed"];
export const CLOSED: Status[] = ["completed", "cancelled"];

export type Tone = "neutral" | "approved" | "pending" | "overdue" | "dark";
export const STATUS_TONE: Record<Status, Tone> = {
  draft: "neutral",
  awaiting_ack: "pending",
  assigned: "neutral",
  in_progress: "neutral",
  waiting_info: "pending",
  awaiting_review: "pending",
  under_review: "pending",
  changes_requested: "overdue",
  resubmitted: "pending",
  approved: "approved",
  final_locked: "dark",
  awaiting_issue: "approved",
  issued: "approved",
  execution: "approved",
  completed: "approved",
  on_hold: "neutral",
  cancelled: "neutral",
};

export const PRIORITIES = ["low", "normal", "high", "critical"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  critical: "Critical",
};

export const REVISION_STATUSES = [
  "draft",
  "under_review",
  "changes_requested",
  "approved",
  "current",
  "superseded",
] as const;
export type RevisionStatus = (typeof REVISION_STATUSES)[number];
export const REVISION_STATUS_LABEL: Record<RevisionStatus, string> = {
  draft: "Draft",
  under_review: "Under review",
  changes_requested: "Changes requested",
  approved: "Approved, not issued",
  current: "Current, controlled",
  superseded: "Superseded",
};
export const REVISION_TONE: Record<RevisionStatus, Tone> = {
  draft: "neutral",
  under_review: "pending",
  changes_requested: "overdue",
  approved: "approved",
  current: "dark",
  superseded: "overdue",
};

export const RFI_STATUSES = ["open", "assigned", "investigating", "responded", "accepted", "closed"] as const;
export type RfiStatus = (typeof RFI_STATUSES)[number];
export const RFI_LABEL: Record<RfiStatus, string> = {
  open: "Open",
  assigned: "Assigned",
  investigating: "Under investigation",
  responded: "Response submitted",
  accepted: "Resolution accepted",
  closed: "Closed",
};
export const RFI_TONE: Record<RfiStatus, Tone> = {
  open: "overdue",
  assigned: "pending",
  investigating: "pending",
  responded: "pending",
  accepted: "approved",
  closed: "neutral",
};

type Template = { name: string; discipline: Discipline | null; steps: string[]; hint: string; hasDrawing: boolean };
export const TEMPLATE_KEYS = ["architectural", "structural", "mep", "independent_review", "site_task"] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export const TEMPLATES: Record<TemplateKey, Template> = {
  architectural: {
    name: "Architectural drawing",
    discipline: "ARC",
    steps: ["Architect prepares", "Architect approves", "Final locked", "Issued to site"],
    hint: "Architect prepares and approves. Shared as reference with Structural and MEP.",
    hasDrawing: true,
  },
  structural: {
    name: "Structural drawing",
    discipline: "STR",
    steps: ["Consultant prepares", "Architect reviews", "Corrections if needed", "Final locked", "Issued to site"],
    hint: "Structural Consultant prepares, Architect reviews coordination and approves.",
    hasDrawing: true,
  },
  mep: {
    name: "MEP drawing",
    discipline: "MEP",
    steps: ["Engineer prepares", "Architect reviews", "Corrections if needed", "Final locked", "Issued to site"],
    hint: "MEP Engineer prepares, Architect reviews coordination and approves.",
    hasDrawing: true,
  },
  independent_review: {
    name: "Independent review",
    discipline: null,
    steps: ["Preparer submits", "A different reviewer checks", "Final locked", "Issued to site"],
    hint: "The reviewer must be a different person from the preparer.",
    hasDrawing: true,
  },
  site_task: {
    name: "Coordination task (no drawing)",
    discipline: null,
    steps: ["Assigned", "Acknowledged", "In progress", "Completed"],
    hint: "For site or coordination work that does not produce a controlled drawing.",
    hasDrawing: false,
  },
};

export type RiskWeights = {
  overduePerDay: number;
  perDependent: number;
  reviewStage: number;
  priority: number;
  ackDelay: number;
  dueSoon: number;
  openRfi: number;
};
export type Baseline = {
  source: string;
  waitingDays?: number;
  approvalDays?: number;
  followUpsPerWeek?: number;
  overdueCount?: number;
  minutesPerFollowUp?: number;
  minutesPerReport?: number;
};
export type ProjectSettings = {
  ackSlaHours: number;
  reviewSlaHours: number;
  dueReminderDays: number;
  remindOnDueDate: boolean;
  /** Days overdue at which the PM is told. Each threshold fires once. */
  escalateAfterDays: number[];
  workingDays: number[]; // 0 = Sunday
  holidays: string[]; // YYYY-MM-DD
  quietHours: { start: number; end: number } | null;
  meeting: { weekday: number; time: string };
  numberingFormat: string;
  /** Per-template policy. PM sign-off is always in addition to technical approval. */
  policies: Partial<Record<TemplateKey, { pmSignoff?: boolean; extraApprovals?: Role[] }>>;
  riskWeights: RiskWeights;
  weeklyReport: boolean;
  dailyReport: boolean;
  baseline: Baseline | null;
  allowAiDocumentText: boolean;
};
export const DEFAULT_SETTINGS: ProjectSettings = {
  ackSlaHours: 24,
  reviewSlaHours: 48,
  dueReminderDays: 2,
  remindOnDueDate: true,
  escalateAfterDays: [1, 3, 7],
  workingDays: [1, 2, 3, 4, 5, 6],
  holidays: [],
  quietHours: { start: 21, end: 8 },
  meeting: { weekday: 1, time: "11:00" },
  numberingFormat: "{PROJECT}-{TOWER}-{FLOOR}-{DISC}-{SEQ4}",
  policies: {},
  riskWeights: {
    overduePerDay: 6,
    perDependent: 8,
    reviewStage: 5,
    priority: 8,
    ackDelay: 8,
    dueSoon: 6,
    openRfi: 10,
  },
  weeklyReport: true,
  dailyReport: false,
  baseline: null,
  allowAiDocumentText: false,
};

export const NOTIFICATION_GROUPS = {
  assignment: "Assignments and handoffs",
  acknowledgement: "Pending acknowledgements",
  deadline: "Deadlines and overdue work",
  review: "Reviews and corrections",
  approval: "Approvals and issued drawings",
  rfi: "Site queries",
  meeting: "Meetings and reports",
} as const;
export type NotificationGroup = keyof typeof NOTIFICATION_GROUPS;
export type UserPrefs = { email: "instant" | "digest" | "off"; muted: NotificationGroup[] };
export const DEFAULT_PREFS: UserPrefs = { email: "instant", muted: [] };

export const CHECKLIST = [
  "Drawing number, title and revision match the register",
  "Grid lines and levels match the architectural reference",
  "No visible conflict with structure or services",
  "Earlier comments have been addressed",
  "Dimensions and notes are legible and complete",
] as const;

export const ALLOWED_EXT: Record<string, { mime: string; preview: boolean; label: string }> = {
  pdf: { mime: "application/pdf", preview: true, label: "PDF" },
  png: { mime: "image/png", preview: true, label: "Image" },
  jpg: { mime: "image/jpeg", preview: true, label: "Image" },
  jpeg: { mime: "image/jpeg", preview: true, label: "Image" },
  dwg: { mime: "application/acad", preview: false, label: "AutoCAD DWG" },
  dxf: { mime: "application/dxf", preview: false, label: "DXF" },
  ifc: { mime: "application/x-step", preview: false, label: "IFC model" },
  rvt: { mime: "application/octet-stream", preview: false, label: "Revit model" },
  xlsx: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    preview: false,
    label: "Excel",
  },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    preview: false,
    label: "Word",
  },
};
export const extOf = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

export const revLabel = (n: number) => `R${n}`;
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();
