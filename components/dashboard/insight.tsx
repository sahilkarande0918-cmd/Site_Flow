import { Sparkles } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Linked } from "@/components/shell/copilot";
import { Badge, Card, CardHead } from "@/components/ui";
import { plural } from "@/lib/time";
import { aiSummary } from "@/server/ai/assistant";
import type { Actor } from "@/server/auth/session";
import type { Metrics } from "@/server/dashboard";
import type { Bottleneck } from "@/server/insights";
import { Donut } from "./widgets";

/** "Moving" is the share of open design work that is neither overdue nor waiting for another drawing. */
export function Coordination({ a, m, open, top, agenda }: { a: Actor; m: Metrics; open: number; top: Bottleneck[]; agenda: { link: string; points: number } | null }) {
  const stuck = Math.min(open, m.overdue + m.blocked);
  const critical = top.filter((b) => b.level === "critical").length;
  return (
    <Card className="h-full">
      <CardHead title="Coordination" />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <Donut value={open ? Math.round(((open - stuck) / open) * 100) : 100} label="moving" />
        <ul className="grid gap-2 text-[14px]">
          <li>
            <Link href="/workflow?tab=bottlenecks" className="hover:underline">
              {plural(critical, "critical blocker")}
            </Link>
          </li>
          <li>
            <Link href="/drawings?flag=unacknowledged" className="hover:underline">
              {plural(m.awaitingAck, "pending receipt")}
            </Link>
          </li>
          <li>
            <Link href="/queries" className="hover:underline">
              {plural(m.openRfis, "open site query", "open site queries")}
            </Link>
          </li>
          {agenda && (
            <li>
              <Link href={agenda.link} className="hover:underline">
                {agenda.points ? "Agenda ready" : "Prepare agenda"}
              </Link>
            </li>
          )}
        </ul>
      </div>
      <div className="mt-5 border-t border-line pt-4">
        <Suspense fallback={<p className="animate-pulse text-[13px] text-muted">Writing the weekly summary</p>}>
          <Summary a={a} />
        </Suspense>
      </div>
    </Card>
  );
}
async function Summary({ a }: { a: Actor }) {
  const s = await aiSummary(a, 7);
  const sources = s.facts.top.map((b) => ({ label: b.label, link: `/drawings/${b.id}` }));
  const lines = s.mode === "ai" ? s.text.split("\n").filter(Boolean) : s.text.split("\nResolve first")[0]!.split("\n").slice(0, 2);
  return (
    <div className="space-y-2 text-[13.5px] leading-relaxed">
      {lines.map((l, i) => (
        <p key={i}>
          <Linked text={l} sources={sources} />
        </p>
      ))}
      <Badge tone={s.mode === "ai" ? "pending" : "neutral"}>
        <Sparkles className="size-3" /> {s.mode === "ai" ? "AI summary of counted facts" : "Counted from project data"}
      </Badge>
    </div>
  );
}
