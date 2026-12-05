import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { BellOff, Mail } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { MarkAll, NotificationLink, PrefsForm } from "@/components/notification/forms";
import { Badge, Card, Empty, PageHead, Pager, TabLinks } from "@/components/ui";
import { cn } from "@/lib/cn";
import { NOTIFICATION_GROUPS, type NotificationGroup } from "@/lib/domain";
import { fmtDateTime, since } from "@/lib/time";
import { db, deliveries, notifications } from "@/server/db";
import { env } from "@/server/env";
import { flat, pageActor, type Search } from "@/server/page";

export const metadata: Metadata = { title: "Notifications" };
const SIZE = 30;
export default async function Notifications({ searchParams }: { searchParams: Search }) {
  const a = await pageActor();
  const q = await flat(searchParams);
  const tab = q.tab === "unread" || q.tab === "settings" ? q.tab : "all";
  const group = Object.hasOwn(NOTIFICATION_GROUPS, q.group ?? "") ? (q.group as NotificationGroup) : undefined;
  const page = Math.max(1, Number(q.page) || 1);
  const mine = and(eq(notifications.userId, a.userId), eq(notifications.projectId, a.projectId));
  const where = and(mine, tab === "unread" ? isNull(notifications.readAt) : undefined, group ? eq(notifications.group, group) : undefined);
  const [rows, [c], [total]] = await Promise.all([
    db.select({ n: notifications, mail: deliveries.status, error: deliveries.lastError }).from(notifications).leftJoin(deliveries, eq(deliveries.id, notifications.deliveryId)).where(where).orderBy(desc(notifications.createdAt)).limit(SIZE).offset((page - 1) * SIZE),
    db.select({ all: sql<number>`count(*)::int`, unread: sql<number>`count(*) filter (where read_at is null)::int` }).from(notifications).where(mine),
    db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(where),
  ]);
  const link = (o: Record<string, string | undefined>) => `/notifications?${new URLSearchParams(Object.entries({ tab, group, ...o }).filter((e): e is [string, string] => !!e[1]))}`;
  return (
    <>
      <PageHead title="Notifications">{c!.unread > 0 && <MarkAll />}</PageHead>
      <TabLinks active={tab} tabs={[{ key: "all", label: "All", href: "/notifications", count: c!.all }, { key: "unread", label: "Unread", href: "/notifications?tab=unread", count: c!.unread }, { key: "settings", label: "Settings", href: "/notifications?tab=settings" }]} />
      {tab === "settings" ? (
        <PrefsForm prefs={a.prefs} email={a.email} demo={env.DEMO_MODE} />
      ) : (
        <>
          <div className="no-bar mb-3 flex gap-1.5 overflow-x-auto">
            {[[undefined, "Every kind"] as const, ...(Object.entries(NOTIFICATION_GROUPS) as [NotificationGroup, string][])].map(([k, l]) => (
              <Link key={l} href={link({ group: k, page: undefined })} aria-current={group === k ? "true" : undefined} className={cn("h-8 shrink-0 rounded-full border px-3.5 text-[13px] leading-[30px]", group === k ? "border-ink bg-card font-medium" : "border-line text-muted hover:text-ink")}>
                {l}
              </Link>
            ))}
          </div>
          <Card className="p-0">
            {rows.length ? (
              <ul className="divide-y divide-line">
                {rows.map(({ n, mail, error }) => (
                  <li key={n.id}>
                    <NotificationLink id={n.id} href={n.link} read={!!n.readAt}>
                      <span className={cn("mt-2 size-2 shrink-0 rounded-full", n.readAt ? "bg-line" : "bg-sand")} />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block", !n.readAt && "font-semibold")}>{n.title}</span>
                        <span className="block text-[13.5px] whitespace-pre-line text-muted">{n.body}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span title={fmtDateTime(n.createdAt, a.tz)}>{since(n.createdAt)} ago</span>
                          {n.automated && <Badge className="py-0.5">Automatic</Badge>}
                          {mail && (
                            <span className={cn("inline-flex items-center gap-1", mail === "failed" && "text-overdue-ink")} title={error ?? undefined}>
                              <Mail className="size-3" /> {{ pending: "Email waiting", sending: "Email sending", sent: "Email sent", captured: "Email captured, not sent", simulated: "Simulated", failed: "Email failed" }[mail]}
                            </span>
                          )}
                        </span>
                      </span>
                    </NotificationLink>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={BellOff} title={tab === "unread" ? "You have read everything" : "No notification here"} />
            )}
          </Card>
          <Pager page={page} size={SIZE} total={total!.n} href={(p) => link({ page: String(p) })} />
        </>
      )}
    </>
  );
}
