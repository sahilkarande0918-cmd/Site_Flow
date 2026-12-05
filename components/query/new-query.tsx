"use client";
import { MessageSquareWarning } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Actions, Dialog } from "@/components/dialog";
import { FileDrop } from "@/components/file-drop";
import { ItemPicker, type Picked } from "@/components/item-picker";
import { Button, Check, Field } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/domain";
import { uploadFile } from "@/lib/upload";

/** Short enough to fill in on site with one hand. */
export function NewQuery({ initial, preset, site }: { initial: boolean; preset: Picked | null; site: boolean }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [open, setOpen] = useState(initial);
  const [item, setItem] = useState<Picked | null>(preset);
  const [photos, setPhotos] = useState<File[]>([]);
  const [step, setStep] = useState("");
  const change = (o: boolean) => {
    if (busy || step) return;
    setOpen(o);
    if (!o && initial) router.replace("/queries", { scroll: false });
  };
  return (
    <Dialog open={open} onOpenChange={change} title="Raise a site query" note="It goes to the consultant responsible for the drawing and to the Project Manager." trigger={<Button><MessageSquareWarning /> Raise a query</Button>}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
          const r = await run(
            async () => {
              const photoIds: string[] = [];
              for (const [i, p] of photos.entries()) {
                setStep(`Sending photograph ${i + 1} of ${photos.length}`);
                photoIds.push((await uploadFile(p, { kind: "rfi_photo" }, () => {})).id);
              }
              return api<{ id: string; number: string }>("/api/rfis", { body: { ...f, workItemId: item?.id ?? null, photoIds, needsRevision: f.needsRevision === "on" && !!item } });
            },
            (x) => `${x.number} sent`,
          );
          setStep("");
          if (r) {
            setOpen(false);
            setPhotos([]);
            router.push(`/queries/${r.id}`);
          }
        }}
      >
        <Field label="What is the problem?">
          <input name="subject" className="field" required minLength={3} maxLength={160} placeholder="For example: beam blocks the drain pipe" />
        </Field>
        <Field label="Describe it">
          <textarea name="description" className="field" required minLength={5} maxLength={4000} rows={3} />
        </Field>
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Drawing</p>
          <ItemPicker value={item} onChange={setItem} filter={site ? "released" : ""} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Exact place">
            <input name="location" className="field" maxLength={160} placeholder="Grid C3, near the lift" />
          </Field>
          <Field label="How urgent?">
            <select name="priority" className="field" defaultValue="normal">
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <FileDrop
          files={photos}
          multiple
          capture
          accept="image/jpeg,image/png"
          disabled={!!step}
          hint="JPG or PNG, up to 8"
          onChange={(f) => {
            if (f.length > 8) toast.error("Add up to 8 photographs.");
            setPhotos(f.slice(0, 8));
          }}
        />
        {item && <Check name="needsRevision" label="The drawing itself needs to change" hint="Also asks the Project Manager or Architect for a new revision." />}
        {step && (
          <p role="status" className="text-[13px] text-muted">
            {step}
          </p>
        )}
        <Actions busy={busy || !!step} label="Send query" onCancel={() => change(false)} />
      </form>
    </Dialog>
  );
}
