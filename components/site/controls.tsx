"use client";
import { Check } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import { api, useAction } from "@/lib/client";

export function AckButton({ url, label = "Acknowledge", size = "md", done = "Receipt acknowledged" }: { url: string; label?: string; size?: "sm" | "md" | "lg"; done?: string }) {
  const { run, busy } = useAction();
  return (
    <Button size={size} disabled={busy} onClick={() => run(() => api(url, { method: "POST" }), done)}>
      <Check /> {busy ? "Saving" : label}
    </Button>
  );
}

/** Slider with a save button, so a stray touch on site never records progress. */
export function ProgressControl({ id, value }: { id: string; value: number }) {
  const { run, busy } = useAction();
  const [v, setV] = useState(value);
  return (
    <div className="flex items-center gap-4">
      <input type="range" min={0} max={100} step={5} value={v} onChange={(e) => setV(Number(e.target.value))} aria-label="Progress in percent" className="h-8 min-w-0 flex-1 accent-ink" />
      <span className="tabular w-11 text-right font-medium">{v}%</span>
      <Button size="sm" variant={v === value ? "secondary" : "primary"} disabled={busy || v === value} onClick={() => run(() => api(`/api/items/${id}/progress`, { body: { progress: v } }), "Progress saved")}>
        Save
      </Button>
    </div>
  );
}
