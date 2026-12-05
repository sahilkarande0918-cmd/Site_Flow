"use client";
import { Send, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Actions, Dialog } from "@/components/dialog";
import { ItemPicker, type Picked } from "@/components/item-picker";
import { Button, Check, Field, IconButton } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { plural } from "@/lib/time";

export function IssueDialog({ ready, contractors, initial, preset }: { ready: Picked[]; contractors: { id: string; name: string }[]; initial: boolean; preset?: string }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [open, setOpen] = useState(initial);
  const [chosen, setChosen] = useState<string[]>(preset ? [preset] : []);
  const [more, setMore] = useState<Picked[]>([]);
  const ids = [...chosen, ...more.map((m) => m.id)];
  return (
    <Dialog wide open={open} onOpenChange={setOpen} title="Issue drawings to site" note="The contractor receives a stamped copy of each approved revision. Older revisions are marked superseded at the same moment." trigger={<Button><Send /> Issue drawings</Button>}>
      <form
        className="grid gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const recipientIds = f.getAll("to");
          if (!ids.length) return void toast.error("Choose at least one drawing.");
          if (!recipientIds.length) return void toast.error("Choose who receives them.");
          const t = await run(() => api<{ id: string; number: string }>("/api/transmittals", { body: { workItemIds: ids, recipientIds, purpose: f.get("purpose"), notes: f.get("notes") } }), (r) => `${r.number} issued`);
          if (t) {
            setOpen(false);
            router.push(`/transmittals/${t.id}`);
          }
        }}
      >
        <fieldset>
          <legend className="mb-2 flex w-full justify-between text-[13px] font-medium">
            Approved and ready
            {ready.length > 1 && (
              <button type="button" className="font-normal underline" onClick={() => setChosen(chosen.length === ready.length ? [] : ready.map((r) => r.id))}>
                {chosen.length === ready.length ? "Clear" : "Choose all"}
              </button>
            )}
          </legend>
          <div className="grid max-h-60 gap-2.5 overflow-y-auto rounded-2xl bg-card p-4">
            {ready.map((r) => (
              <Check key={r.id} label={r.label} hint={r.title} checked={chosen.includes(r.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} />
            ))}
            {!ready.length && <p className="text-[13px] text-muted">No approved drawing is waiting to be issued.</p>}
          </div>
        </fieldset>
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Send another copy of a drawing already on site</p>
          {more.map((m) => (
            <div key={m.id} className="mb-1.5 flex items-center justify-between rounded-xl bg-card py-1 pr-1 pl-3">
              {m.label}
              <IconButton label={`Remove ${m.label}`} className="size-8 bg-transparent" onClick={() => setMore(more.filter((x) => x.id !== m.id))}>
                <X className="!size-4" />
              </IconButton>
            </div>
          ))}
          <ItemPicker value={null} filter="issuable" exclude={[...ids, ...ready.map((r) => r.id)]} onChange={(p) => p && setMore([...more, p])} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium">Recipients</legend>
            <div className="grid gap-2">
              {contractors.map((c) => (
                <Check key={c.id} name="to" value={c.id} label={c.name} defaultChecked={contractors.length === 1} />
              ))}
              {!contractors.length && <p className="text-[13px] text-muted">Add a contractor in Settings first.</p>}
            </div>
          </fieldset>
          <Field label="Purpose">
            <select name="purpose" className="field">
              {["For construction", "For information", "For tender", "As built"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Notes for the recipient">
          <textarea name="notes" className="field !min-h-20" maxLength={2000} />
        </Field>
        <p className="text-[13px] text-muted">An issued transmittal cannot be changed. Corrections need a new one.</p>
        <Actions busy={busy} disabled={!ids.length || !contractors.length} label={`Issue ${plural(ids.length, "drawing")}`} onCancel={() => setOpen(false)} />
      </form>
    </Dialog>
  );
}
