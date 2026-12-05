"use client";
import { type FormEvent, useState } from "react";
import { Actions, Dialog } from "@/components/dialog";
import { Button, Field } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { type Role, ROLE_LABEL } from "@/lib/domain";

type Act = { action: string; label: string; needsText: boolean };
export function QueryActions({ id, version, actions, people, today }: { id: string; version: number; actions: Act[]; people: { id: string; name: string; role: string }[]; today: string }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState<Act | null>(null);
  const send = (a: Act, body: Record<string, unknown> = {}) => run(() => api(`/api/rfis/${id}`, { body: { action: a.action, version, ...body } }).then(() => true), `${a.label}: done`);
  const main = ["respond", "accept", "close", "investigate"];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.map((a) => (
        <Button key={a.action} variant={main.includes(a.action) ? "primary" : "secondary"} disabled={busy} onClick={() => (a.needsText || a.action === "assign" ? setOpen(a) : send(a))}>
          {a.label}
        </Button>
      ))}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open?.label ?? ""}>
        <form
          className="grid gap-4"
          onSubmit={async (e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            const f = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v !== ""));
            if (await send(open!, f)) setOpen(null);
          }}
        >
          {open?.action === "assign" ? (
            <>
              <Field label="Who should answer?">
                <select name="assigneeId" required className="field" defaultValue="">
                  <option value="" disabled>
                    Choose
                  </option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}, {ROLE_LABEL[p.role as Role]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Answer by">
                <input type="date" name="dueDate" min={today} className="field" />
              </Field>
            </>
          ) : (
            <Field label={open?.action === "respond" ? "Your response" : open?.action === "return" ? "What is still unresolved?" : "What must change on the drawing?"}>
              <textarea name="text" required autoFocus className="field" rows={5} maxLength={4000} />
            </Field>
          )}
          <Actions busy={busy} label={open?.label ?? ""} onCancel={() => setOpen(null)} />
        </form>
      </Dialog>
    </div>
  );
}
export function QueryReply({ id }: { id: string }) {
  const { run, busy } = useAction();
  return (
    <form
      className="mt-5 flex items-end gap-2 border-t border-line pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const el = e.currentTarget;
        const body = new FormData(el).get("body");
        // Keep what was typed while this message was still being sent.
        if ((await run(() => api(`/api/rfis/${id}`, { method: "PUT", body: { body } }))) && new FormData(el).get("body") === body) el.reset();
      }}
    >
      <textarea name="body" required rows={1} maxLength={4000} aria-label="Message" placeholder="Write a message" className="field !min-h-10" />
      <Button type="submit" disabled={busy}>
        Send
      </Button>
    </form>
  );
}
