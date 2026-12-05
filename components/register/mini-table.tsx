import Link from "next/link";
import { Avatar, Badge, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { revLabel } from "@/lib/domain";
import { dueText } from "@/lib/time";
import type { ItemRow } from "@/server/register";

/** Compact, read-only register for dashboards and lists. */
export function RegisterTable({ rows, today }: { rows: ItemRow[]; today: string }) {
  if (!rows.length) return <p className="py-8 text-center text-[13px] text-muted">No drawing to show.</p>;
  return (
    <div className="scroll-x -mx-5">
      <table className="w-full min-w-[560px] text-[13.5px]">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="pb-2 pl-5 font-medium">Drawing</th>
            <th className="pb-2 font-medium">With</th>
            <th className="pb-2 font-medium">Rev</th>
            <th className="pb-2 font-medium">Status</th>
            <th className="pr-5 pb-2 text-right font-medium">Deadline</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="group relative border-t border-line transition-colors hover:bg-workspace">
              <td className="max-w-64 py-2.5 pr-3 pl-5">
                <Link href={`/drawings/${r.id}`} className="block truncate font-medium after:absolute after:inset-0">
                  {r.label}
                </Link>
                <span className="block truncate text-xs text-muted">{r.title}</span>
              </td>
              <td className="pr-3">
                {r.owner ? (
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <Avatar name={r.owner} size={24} /> {r.owner.split(" ")[0]}
                  </span>
                ) : (
                  ""
                )}
              </td>
              <td className="tabular pr-3">{r.latestRevision === null ? "" : revLabel(r.latestRevision)}</td>
              <td className="pr-3">{r.overdue ? <Badge tone="overdue">Overdue</Badge> : <StatusBadge status={r.status} />}</td>
              <td className={cn("pr-5 text-right whitespace-nowrap", r.overdue ? "text-overdue-ink" : "text-muted")}>{r.dueDate && !r.approvedAt ? dueText(r.dueDate, today) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
