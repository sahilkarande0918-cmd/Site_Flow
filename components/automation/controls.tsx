"use client";
import { Play } from "lucide-react";
import { Button } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { plural } from "@/lib/time";

export function RunDemo() {
  const { run, busy } = useAction();
  return (
    <Button disabled={busy} onClick={() => run(() => api<{ done: number; skipped: number; emails: number }>("/api/automation", { body: { aheadHours: 48 } }), (r) => (r.done || r.emails ? `${plural(r.done, "task")} done, ${plural(r.emails, "email")} written` : "Nothing was due in the next 48 hours"))}>
      <Play /> {busy ? "Running" : "Run the next 48 hours now"}
    </Button>
  );
}
export function RetryButton({ kind, id }: { kind: "job" | "delivery"; id: string }) {
  const { run, busy } = useAction();
  return (
    <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => api("/api/automation", { method: "PATCH", body: { kind, id } }), "Back in the queue")}>
      Retry
    </Button>
  );
}
