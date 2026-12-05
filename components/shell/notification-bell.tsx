"use client";
import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Popover as P } from "radix-ui";
import { useCallback, useEffect, useState } from "react";
import { IconButton } from "@/components/ui";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { since } from "@/lib/time";

type Latest = { id: string; title: string; body: string; link: string; readAt: string | null; createdAt: string };
export function NotificationBell() {
  const path = usePathname();
  const [data, setData] = useState<{ unread: number; latest: Latest[] }>({ unread: 0, latest: [] });
  const [open, setOpen] = useState(false);
  const load = useCallback(() => {
    if (document.visibilityState === "visible") api<typeof data>("/api/notifications").then(setData, () => {});
  }, []);
  // After each navigation, then once a minute while the page is visible.
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, [load, path]);
  const read = (n: Latest) => {
    setOpen(false);
    if (!n.readAt) void api("/api/notifications", { body: { ids: [n.id] } }).then(load, () => {});
  };
  return (
    <P.Root open={open} onOpenChange={setOpen}>
      <P.Trigger asChild>
        <IconButton label={data.unread ? `Notifications, ${data.unread} unread` : "Notifications"}>
          <Bell />
          {data.unread > 0 && (
            <span className="tabular absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-sand px-1 text-[10.5px] font-bold text-ink">
              {data.unread > 99 ? "99+" : data.unread}
            </span>
          )}
        </IconButton>
      </P.Trigger>
      <P.Portal>
        <P.Content align="end" sideOffset={8} collisionPadding={12} className="z-40 w-[min(380px,calc(100vw-24px))] animate-fade rounded-2xl border border-line bg-card p-1.5 shadow-[0_14px_44px_-16px_rgb(17_17_17/0.28)] outline-none">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="font-semibold">Notifications</span>
            {data.unread > 0 && (
              <button type="button" className="text-[13px] text-muted hover:text-ink" onClick={() => api("/api/notifications", { body: { ids: "all" } }).then(load, () => {})}>
                Mark all as read
              </button>
            )}
          </div>
          <ul className="max-h-[60dvh] overflow-y-auto">
            {data.latest.map((n) => (
              <li key={n.id}>
                <Link href={n.link} onClick={() => read(n)} className="flex gap-3 rounded-xl px-3 py-2.5 hover:bg-fill">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-line" : "bg-sand")} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-[13.5px]", !n.readAt && "font-semibold")}>{n.title}</span>
                    <span className="line-clamp-2 text-xs text-muted">{n.body}</span>
                    <span className="text-xs text-muted">{since(n.createdAt)} ago</span>
                  </span>
                </Link>
              </li>
            ))}
            {!data.latest.length && <li className="px-3 py-8 text-center text-[13px] text-muted">Nothing new for you.</li>}
          </ul>
          <Link href="/notifications" onClick={() => setOpen(false)} className="mt-1 block rounded-xl py-2.5 text-center text-[13px] font-medium hover:bg-fill">
            See all notifications
          </Link>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
