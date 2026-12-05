import type { Revision, WorkItem } from "@/server/db";
import {
  DISCIPLINE_ROLE,
  IN_REVIEW,
  type ProjectSettings,
  type Role,
  ROLE_LABEL,
  type Status,
  STATUS_LABEL,
  TEMPLATES,
  type TemplateKey,
} from "@/lib/domain";

// The transition table. Pure functions only: the server uses them to validate, the UI to decide which buttons to
// offer, the assistant to explain what happens next. docs/WORKFLOW_RULES.md mirrors this file.

export type Me = { userId: string; role: Role };
export type Policy = { pmSignoff: boolean; extraApprovals: Role[] };
export type Ctx = {
  item: WorkItem;
  latest: Pick<Revision, "status" | "fileId" | "number"> | null;
  approvals: string[]; // kinds recorded for the latest revision
  policy: Policy;
  reviewerRole: Role | null;
  acknowledgedIssue: boolean; // this person acknowledged the transmittal of the controlled revision
};

export const ACTIONS = [
  "assign",
  "acknowledge",
  "start",
  "submit",
  "approve",
  "request_changes",
  "start_review",
  "sign_off",
  "provide_info",
  "request_info",
  "start_execution",
  "complete",
  "hold",
  "resume",
  "cancel",
] as const;
export type Action = (typeof ACTIONS)[number];

type Rule = {
  label: string;
  from: Status[];
  who: (me: Me, c: Ctx) => boolean;
  /** A reason this cannot happen yet, shown next to the button. */
  blocked?: (me: Me, c: Ctx) => string | null;
  needsReason?: boolean;
  confirm?: string;
};

const WORKING: Status[] = ["assigned", "in_progress", "changes_requested"];
const isAssignee = (me: Me, c: Ctx) => c.item.assigneeId === me.userId;
const isPm = (me: Me) => me.role === "pm";
const hasDrawing = (c: Ctx) => TEMPLATES[c.item.template].hasDrawing;
const onSite = (me: Me, c: Ctx) => me.role === "contractor" && c.item.ownerId === me.userId;

export function policyFor(s: ProjectSettings, t: TemplateKey): Policy {
  const p = s.policies[t] ?? {};
  return { pmSignoff: p.pmSignoff ?? false, extraApprovals: p.extraApprovals ?? [] };
}

/** Who may prepare an item. Null means any project member. */
export function preparerRoles(i: Pick<WorkItem, "template" | "discipline">): Role[] | null {
  if (i.template === "site_task") return null;
  if (i.template === "independent_review") return ["architect", "structural", "mep"];
  return [DISCIPLINE_ROLE[i.discipline]];
}

/** Approvals needed before a revision is final. The Architect's technical approval can be added to, never replaced. */
export function requiredApprovals(c: Pick<Ctx, "item" | "policy" | "reviewerRole">): string[] {
  const extra = new Set<Role>(c.policy.extraApprovals.filter((r) => r === "structural" || r === "mep"));
  if (c.item.template === "independent_review" && c.reviewerRole !== "architect") extra.add("architect");
  return ["technical", ...[...extra].map((r) => `extra:${r}`)];
}
export const missingApprovals = (c: Ctx) => requiredApprovals(c).filter((k) => !c.approvals.includes(k));

/** The approval this person is able to give right now, if any. */
export function approvalKindFor(me: Me, c: Ctx): string | null {
  const missing = missingApprovals(c);
  if (missing.includes("technical")) {
    if (c.item.template === "independent_review")
      return c.item.reviewerId === me.userId && c.item.assigneeId !== me.userId ? "technical" : null;
    return me.role === "architect" ? "technical" : null;
  }
  return missing.includes(`extra:${me.role}`) ? `extra:${me.role}` : null;
}

export const RULES: Record<Action, Rule> = {
  assign: { label: "Assign", from: ["draft"], who: isPm },
  acknowledge: { label: "Acknowledge", from: ["awaiting_ack"], who: isAssignee },
  start: { label: "Start work", from: ["assigned"], who: isAssignee },
  submit: {
    label: "Submit for review",
    from: WORKING,
    who: (me, c) => isAssignee(me, c) && hasDrawing(c),
    blocked: (_me, c) =>
      c.latest?.status === "draft" && c.latest.fileId ? null : "Upload a new revision before submitting.",
  },
  request_info: { label: "Request information", from: WORKING, who: isAssignee, needsReason: true },
  provide_info: {
    label: "Provide information",
    from: ["waiting_info"],
    who: (me, c) => c.item.ownerId === me.userId || isPm(me),
    needsReason: true,
  },
  start_review: {
    label: "Start review",
    from: ["awaiting_review", "resubmitted"],
    who: (me, c) => approvalKindFor(me, c) === "technical",
  },
  approve: {
    label: "Approve",
    from: [...IN_REVIEW, "approved"],
    who: (me, c) => approvalKindFor(me, c) !== null,
    confirm:
      "Approving locks this revision once every required approval is in. It can never be edited or replaced, only superseded by a new revision.",
  },
  request_changes: {
    label: "Request correction",
    from: [...IN_REVIEW, "approved"],
    who: (me, c) => approvalKindFor(me, c) !== null,
    needsReason: true,
  },
  sign_off: { label: "PM coordination sign-off", from: ["final_locked"], who: isPm },
  start_execution: {
    label: "Start execution",
    from: ["issued"],
    who: onSite,
    blocked: (_me, c) =>
      c.item.executionHold
        ? "This drawing is on hold for execution while a change is prepared."
        : c.acknowledgedIssue
          ? null
          : "Acknowledge the issued drawing first.",
  },
  complete: {
    label: "Mark completed",
    from: ["in_progress", "execution"],
    who: (me, c) => (c.item.status === "execution" ? onSite(me, c) : isAssignee(me, c) && !hasDrawing(c)),
    blocked: (_me, c) =>
      c.item.status === "execution" && c.item.executionHold ? "This drawing is on hold for execution." : null,
    confirm: "This closes the work item.",
  },
  hold: {
    label: "Put on hold",
    from: ["draft", "awaiting_ack", ...WORKING, "waiting_info", ...IN_REVIEW],
    who: isPm,
    needsReason: true,
  },
  resume: { label: "Resume", from: ["on_hold"], who: isPm },
  cancel: {
    label: "Cancel work item",
    from: ["draft", "awaiting_ack", ...WORKING, "waiting_info", "on_hold"],
    // A drawing already controlled on site is revised or put on hold, never cancelled.
    who: (me, c) => isPm(me) && !c.item.releasedRevisionId,
    needsReason: true,
    confirm: "The item leaves all registers and reminders. Its history is kept.",
  },
};

export type AvailableAction = {
  action: Action;
  label: string;
  blocked: string | null;
  needsReason: boolean;
  confirm: string | null;
};
export function availableActions(me: Me, c: Ctx): AvailableAction[] {
  return ACTIONS.filter((a) => RULES[a].from.includes(c.item.status) && RULES[a].who(me, c)).map((action) => {
    const r = RULES[action];
    return {
      action,
      label:
        action === "approve" && approvalKindFor(me, c)?.startsWith("extra:")
          ? `Approve as ${ROLE_LABEL[me.role]}`
          : r.label,
      blocked: r.blocked?.(me, c) ?? null,
      needsReason: !!r.needsReason,
      confirm: r.confirm ?? null,
    };
  });
}

/** Why an action is refused, in words the person can act on. Null when it is allowed. */
export function refusal(action: Action, me: Me, c: Ctx): { message: string; status: number } | null {
  const r = RULES[action];
  if (!r.from.includes(c.item.status))
    return { message: `"${r.label}" is not possible while this item is "${STATUS_LABEL[c.item.status]}".`, status: 409 };
  if (!r.who(me, c)) return { message: `Only the responsible person can use "${r.label}" on this item.`, status: 403 };
  const b = r.blocked?.(me, c);
  return b ? { message: b, status: 409 } : null;
}

/** One sentence answering "what happens next", used on every screen. */
export function nextAction(i: Pick<WorkItem, "status" | "template" | "executionHold">): string {
  if (i.executionHold && (i.status === "issued" || i.status === "execution"))
    return "Do not build. A change is being prepared";
  const map: Record<Status, string> = {
    draft: "Assign a responsible person",
    awaiting_ack: "Acknowledge receipt",
    assigned: "Start work",
    in_progress: TEMPLATES[i.template].hasDrawing ? "Upload the drawing and submit for review" : "Complete the task",
    waiting_info: "Provide the missing information",
    awaiting_review: "Review the drawing",
    under_review: "Approve or request correction",
    changes_requested: "Correct and resubmit",
    resubmitted: "Check the corrected revision",
    approved: "Give the remaining approval",
    final_locked: "PM coordination sign-off",
    awaiting_issue: "Issue to the contractor",
    issued: "Acknowledge and start execution",
    execution: "Report progress and completion",
    completed: "Nothing further",
    on_hold: "Resume when ready",
    cancelled: "Nothing further",
  };
  return map[i.status];
}
