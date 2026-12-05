import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Status, TemplateKey } from "@/lib/domain";

const DRAWING: [string, Status[]][] = [
  ["Assigned", ["draft", "awaiting_ack", "assigned"]],
  ["Preparing", ["in_progress", "waiting_info", "changes_requested", "on_hold"]],
  ["Review", ["awaiting_review", "under_review", "resubmitted", "approved"]],
  ["Sign-off", ["final_locked"]],
  ["Ready to issue", ["awaiting_issue"]],
  ["On site", ["issued", "execution"]],
  ["Completed", ["completed"]],
];
const TASK: [string, Status[]][] = [
  ["Assigned", ["draft", "awaiting_ack", "assigned"]],
  ["In progress", ["in_progress", "waiting_info", "on_hold"]],
  ["Completed", ["completed"]],
];
/** Where the item is on its path. */
export function Stepper({ template, status, signoff }: { template: TemplateKey; status: Status; signoff: boolean }) {
  if (status === "cancelled") return null;
  const steps = (template === "site_task" ? TASK : DRAWING).filter(([l]) => l !== "Sign-off" || signoff || status === "final_locked");
  const at = steps.findIndex(([, s]) => s.includes(status));
  return (
    <ol className="no-bar flex gap-1 overflow-x-auto border-t border-line px-5 py-4">
      {steps.map(([label], i) => (
        <li key={label} aria-current={i === at ? "step" : undefined} className="min-w-24 flex-1">
          <span className={cn("block h-1.5 rounded-full", i < at ? "bg-ink" : i === at ? "bg-sand" : "bg-fill")} />
          <span className={cn("mt-2 flex items-center gap-1 text-[12.5px] whitespace-nowrap", i === at ? "font-semibold" : "text-muted")}>
            {i < at && <Check className="size-3" />} {label}
          </span>
        </li>
      ))}
    </ol>
  );
}
