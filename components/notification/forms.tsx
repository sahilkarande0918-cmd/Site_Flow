"use client";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Button, Card, CardHead, Check } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { NOTIFICATION_GROUPS, type NotificationGroup, type UserPrefs } from "@/lib/domain";

export function MarkAll() {
  const { run, busy } = useAction();
  return (
    <Button variant="secondary" disabled={busy} onClick={() => run(() => api("/api/notifications", { body: { ids: "all" } }), "All marked as read")}>
      Mark all as read
    </Button>
  );
}
export function NotificationLink({ id, href, read, children }: { id: string; href: string; read: boolean; children: ReactNode }) {
  return (
    <Link href={href} onClick={() => !read && void api("/api/notifications", { body: { ids: [id] } }).catch(() => {})} className="flex gap-4 px-5 py-4 transition-colors hover:bg-workspace">
      {children}
    </Link>
  );
}
export function PrefsForm({ prefs, email, demo }: { prefs: UserPrefs; email: string; demo: boolean }) {
  const { run, busy } = useAction();
  const [mode, setMode] = useState(prefs.email);
  const [muted, setMuted] = useState(prefs.muted);
  return (
    <Card className="max-w-2xl">
      <CardHead title="Emails" note={`To ${email}. Everything always appears in SiteFlow as well.`} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => api("/api/notifications", { method: "PUT", body: { email: mode, muted } }), "Settings saved");
        }}
        className="grid gap-7"
      >
        <fieldset className="grid gap-3">
          <legend className="sr-only">How often</legend>
          {(
            [
              ["instant", "As things happen", "Updates that arrive together are combined into one email"],
              ["digest", "Once a day", "One summary each morning at 8:30"],
              ["off", "No email", "Only inside SiteFlow"],
            ] as const
          ).map(([v, l, h]) => (
            <label key={v} className="flex cursor-pointer gap-3">
              <input type="radio" name="mode" checked={mode === v} onChange={() => setMode(v)} className="mt-0.5 size-[18px] accent-ink" />
              <span>
                {l}
                <span className="block text-xs text-muted">{h}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="grid gap-3" disabled={mode === "off"}>
          <legend className="mb-3 text-[13px] font-medium">Send emails about</legend>
          {(Object.entries(NOTIFICATION_GROUPS) as [NotificationGroup, string][]).map(([k, l]) => (
            <Check key={k} label={l} checked={!muted.includes(k)} onChange={(e) => setMuted(e.target.checked ? muted.filter((m) => m !== k) : [...muted, k])} />
          ))}
        </fieldset>
        {demo && <p className="text-[13px] text-muted">In the demonstration, emails are written and shown under Automation but not sent.</p>}
        <Button type="submit" disabled={busy} className="w-fit">
          Save
        </Button>
      </form>
    </Card>
  );
}
