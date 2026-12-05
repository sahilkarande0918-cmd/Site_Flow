"use client";
import { FilePlus2, Octagon, Pencil, Plus, Send, Share2, Upload, X } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Actions, Dialog } from "@/components/dialog";
import { FileDrop } from "@/components/file-drop";
import { ItemPicker, type Picked } from "@/components/item-picker";
import { Bar, Button, Check, Field, IconButton, Notice } from "@/components/ui";
import { api, ApiError, useAction } from "@/lib/client";
import { PRIORITIES, PRIORITY_LABEL, type Role, ROLE_LABEL, revLabel } from "@/lib/domain";
import { useUpload } from "@/lib/upload";
import type { Facets } from "@/server/register";
import type { AvailableAction } from "@/server/workflow-rules";

type People = { id: string; name: string; role: string }[];
const form = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v !== "")) as Record<string, string>;
};
const DONE: Record<string, string> = {
  acknowledge: "Receipt acknowledged",
  start: "Work started",
  submit: "Submitted for review",
  request_info: "Request sent",
  provide_info: "Information sent",
  start_review: "Review started",
  approve: "Approved",
  request_changes: "Correction requested",
  sign_off: "Signed off",
  complete: "Marked completed",
};

const ASK: Record<string, string> = { request_info: "What is missing?", provide_info: "Information", request_changes: "What needs correcting?", complete: "As-built note" };

/** The buttons the server says this person may use now. Actions that need words or a confirmation open a dialog. */
export function ActionBar({ id, version, actions, people, me, today, dueDate, checklist, assigned, extra }: { id: string; version: number; actions: AvailableAction[]; people: People; me: string; today: string; dueDate: string | null; checklist?: readonly string[]; assigned: boolean; extra?: Record<string, unknown> }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState<AvailableAction | null>(null);
  const [ticks, setTicks] = useState<boolean[]>((extra?.checklist as boolean[]) ?? []);
  const send = (action: string, body: Record<string, unknown> = {}) => run(() => api(`/api/items/${id}/transition`, { body: { action, version, ...body } }), DONE[action] ?? "Saved");
  const quick = (a: AvailableAction) => !a.needsReason && !a.confirm;
  const strong = ["acknowledge", "start", "submit", "approve", "sign_off", "assign", "start_execution", "provide_info", "resume"];
  const review = open?.action === "approve";
  return (
    <>
      {actions.map((a) => (
        <span key={a.action} className="inline-flex items-center gap-2">
          <Button variant={strong.includes(a.action) && !a.blocked ? "primary" : a.action === "cancel" ? "ghost" : "secondary"} disabled={busy || !!a.blocked || (a.action === "assign" && !assigned)} title={a.blocked ?? undefined} onClick={() => (quick(a) ? send(a.action) : setOpen(a))}>
            {a.label}
          </Button>
          {a.blocked && <span className="text-[13px] text-muted">{a.blocked}</span>}
          {a.action === "assign" && !assigned && <span className="text-[13px] text-muted">Choose a responsible person in the register first.</span>}
        </span>
      ))}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open?.label ?? ""} note={open?.confirm ?? undefined}>
        <form
          onSubmit={async (e) => {
            const f = form(e);
            if (await send(open!.action, { ...f, ...(review ? { checklist: checklist?.map((_, i) => !!ticks[i]) } : {}) })) setOpen(null);
          }}
          className="grid gap-4"
        >
          {review && checklist && (
            <fieldset className="grid gap-2.5 rounded-2xl bg-card p-4">
              <legend className="sr-only">Review checklist</legend>
              {checklist.map((c, i) => (
                <Check key={c} label={c} checked={!!ticks[i]} onChange={(e) => setTicks(checklist.map((_, n) => (n === i ? e.target.checked : !!ticks[n])))} />
              ))}
            </fieldset>
          )}
          {open?.action === "request_info" && (
            <Field label="Who can provide it?">
              <select name="infoFromId" className="field" required defaultValue={people.find((p) => p.role === "pm")?.id}>
                {people.filter((p) => p.id !== me).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {ROLE_LABEL[p.role as Role]}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label={review ? "Remarks" : (ASK[open?.action ?? ""] ?? "Reason")} hint={open?.action === "request_changes" ? "Your open comments on the drawing are included automatically." : undefined}>
            <textarea name="reason" className="field" maxLength={2000} required={!!open?.needsReason && open.action !== "request_changes"} autoFocus />
          </Field>
          {open?.action === "request_changes" && (
            <Field label="New deadline">
              <input type="date" name="dueDate" className="field" min={today} defaultValue={dueDate && dueDate >= today ? dueDate : ""} />
            </Field>
          )}
          {review && <p className="text-[13px] text-muted">Approval in SiteFlow records your name, time and remarks. It is not a legal digital signature.</p>}
          <Actions busy={busy} label={open?.label ?? ""} onCancel={() => setOpen(null)} tone={open?.action === "cancel" ? "danger" : undefined} />
        </form>
      </Dialog>
    </>
  );
}

export function UploadRevision({ id, version, number, replacing, demo }: { id: string; version: number; number: number; replacing: boolean; demo: boolean }) {
  const { run, busy } = useAction();
  const up = useUpload();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [dup, setDup] = useState<{ fileId: string; message: string } | null>(null);
  const working = busy || up.progress !== null;
  const attach = async (fileId: string, notes: string, confirmDuplicate = false) => {
    try {
      const r = await api<{ number: number }>(`/api/items/${id}/revisions`, { body: { fileId, notes, version, confirmDuplicate } });
      await run(async () => r, `${revLabel(r.number)} uploaded`);
      setOpen(false);
      setFiles([]);
      setDup(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "duplicate_file") setDup({ fileId, message: e.message });
      else toast.error(e instanceof Error ? e.message : "The revision could not be saved.");
    }
  };
  const sample = async () => {
    const res = await fetch(`/api/demo/sample?item=${id}`);
    if (!res.ok) return toast.error("The sample drawing could not be created.");
    setFiles([new File([await res.blob()], res.headers.get("x-filename") ?? "sample.pdf", { type: "application/pdf" })]);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !working && setOpen(o)}
      title={`Upload ${revLabel(number)}`}
      note={replacing ? `This replaces the file of your unsubmitted draft ${revLabel(number)}. The earlier file stays on record.` : "Earlier revisions stay exactly as they are."}
      trigger={
        <Button variant={replacing ? "secondary" : "primary"}>
          <Upload /> {replacing ? `Replace draft ${revLabel(number)}` : `Upload ${revLabel(number)}`}
        </Button>
      }
    >
      <form
        onSubmit={async (e) => {
          const notes = form(e).notes ?? "";
          if (dup) return attach(dup.fileId, notes, true);
          const f = files[0];
          if (!f) return toast.error("Choose a file first.");
          try {
            const done = await up.start(f, { kind: "revision", workItemId: id });
            await attach(done.id, notes);
          } catch (x) {
            if (!(x instanceof DOMException)) toast.error(x instanceof Error ? x.message : "The upload failed.");
          }
        }}
        className="grid gap-4"
      >
        <FileDrop files={files} onChange={(f) => (setFiles(f), setDup(null))} disabled={working} hint="PDF is best, it can be reviewed in the browser. Up to 100 MB" />
        {demo && (
          <button type="button" onClick={sample} disabled={working} className="flex items-center gap-2 justify-self-start text-[13.5px] font-medium underline decoration-sand decoration-2 underline-offset-4">
            <FilePlus2 className="size-4" /> Use a sample drawing
          </button>
        )}
        <Field label="What changed?">
          <textarea name="notes" className="field !min-h-20" maxLength={2000} placeholder="For example: beam depth reduced near grid C3" />
        </Field>
        {up.progress !== null && (
          <div className="flex items-center gap-3" role="status">
            <Bar value={up.progress} max={100} className="flex-1" />
            <span className="tabular w-10 text-right text-[13px]">{up.progress}%</span>
            <Button size="sm" variant="ghost" onClick={up.cancel}>
              Cancel
            </Button>
          </div>
        )}
        {dup && <Notice tone="pending">{dup.message}</Notice>}
        <Actions busy={working} disabled={!files.length} label={dup ? "Attach anyway" : "Upload"} onCancel={() => setOpen(false)} />
      </form>
    </Dialog>
  );
}

export function AttachmentButton({ id, kind }: { id: string; kind: "attachment" | "site_photo" }) {
  const { run, busy } = useAction();
  const up = useUpload();
  const photo = kind === "site_photo";
  return (
    <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border border-line px-3.5 text-[13px] font-medium focus-within:outline-2 focus-within:outline-ink hover:bg-workspace">
      <Plus className="size-4" /> {up.progress !== null ? `${up.progress}%` : busy ? "Saving" : photo ? "Add photo" : "Add file"}
      <input
        type="file"
        className="sr-only"
        accept={photo ? "image/jpeg,image/png" : undefined}
        disabled={busy || up.progress !== null}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(() => up.start(f, { kind, workItemId: id }), photo ? "Photograph added" : "File added");
        }}
      />
    </label>
  );
}

export function ShareDialog({ id, revisions, people }: { id: string; revisions: { id: string; label: string }[]; people: People }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Share as a design reference" note="They can open this revision, are asked to acknowledge it, and can start work that depends on it." trigger={<Button size="sm" variant="secondary"><Share2 /> Share</Button>}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          const toIds = d.getAll("to");
          if (!toIds.length) return void toast.error("Choose at least one person.");
          if ((await run(() => api(`/api/items/${id}/share`, { body: { revisionId: d.get("revisionId"), toIds, note: d.get("note") } }).then(() => true), "Shared")) === true) setOpen(false);
        }}
      >
        <Field label="Revision">
          <select name="revisionId" className="field">
            {revisions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="grid gap-2.5 rounded-2xl bg-card p-4">
          <legend className="sr-only">Share with</legend>
          {people.map((p) => (
            <Check key={p.id} name="to" value={p.id} label={p.name} hint={ROLE_LABEL[p.role as Role]} />
          ))}
        </fieldset>
        <Field label="Note">
          <textarea name="note" className="field !min-h-20" maxLength={1000} />
        </Field>
        <Actions busy={busy} label="Share" onCancel={() => setOpen(false)} />
      </form>
    </Dialog>
  );
}

function ReasonDialog({ trigger, title, note, label, url, body, done, tone }: { trigger: ReactNode; title: string; note: string; label: string; url: string; body?: Record<string, unknown>; done: string; tone?: "danger" }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} note={note} trigger={trigger}>
      <form
        onSubmit={async (e) => {
          const f = form(e);
          if ((await run(() => api(url, { body: { ...body, reason: f.reason } }).then(() => true), done)) === true) setOpen(false);
        }}
      >
        <Field label="Reason">
          <textarea name="reason" required minLength={5} maxLength={2000} className="field" autoFocus />
        </Field>
        <Actions busy={busy} label={label} onCancel={() => setOpen(false)} tone={tone} />
      </form>
    </Dialog>
  );
}
export const RequestRevision = ({ id }: { id: string }) => (
  <ReasonDialog trigger={<Button size="sm" variant="secondary">Request a new revision</Button>} title="Request a new revision" note="The Project Manager or Architect decides. The approved revision is never changed." label="Send request" url={`/api/items/${id}/revision-request`} done="Request sent" />
);
export const HoldToggle = ({ id, hold }: { id: string; hold: boolean }) =>
  hold ? (
    <ReasonDialog trigger={<Button size="sm" variant="secondary">Lift the stop</Button>} title="Allow building to continue?" note="Everyone holding the drawing is told that the current revision may be used again." label="Lift the stop" url={`/api/items/${id}/hold`} body={{ hold: false }} done="The contractor has been told" />
  ) : (
    <ReasonDialog trigger={<Button size="sm" variant="danger"><Octagon /> Stop use on site</Button>} title="Stop building from this drawing?" note="Everyone holding the drawing is told at once not to build from it." label="Stop use on site" url={`/api/items/${id}/hold`} body={{ hold: true }} done="The contractor has been told to stop" tone="danger" />
  );

export function DecideRequest({ id, people, assigneeId, today, released }: { id: string; people: People; assigneeId: string | null; today: string; released: boolean }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState<"yes" | "no" | null>(null);
  return (
    <span className="flex gap-2">
      <Button size="sm" onClick={() => setOpen("yes")}>
        Authorise
      </Button>
      <Button size="sm" variant="secondary" onClick={() => setOpen("no")}>
        Decline
      </Button>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open === "yes" ? "Authorise a new revision" : "Decline the request"} note={open === "yes" ? "A new draft is opened for the person below. The approved revision stays on record unchanged." : "The person who asked is told why."}>
        <form
          className="grid gap-4 text-text"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const body = { authorise: open === "yes", note: String(f.get("note") ?? ""), ...(open === "yes" ? { assigneeId: f.get("assigneeId"), dueDate: f.get("dueDate") || undefined, holdExecution: f.get("hold") === "on" } : {}) };
            if ((await run(() => api(`/api/revision-requests/${id}`, { body }).then(() => true), open === "yes" ? "New revision authorised" : "Request declined")) === true) setOpen(null);
          }}
        >
          {open === "yes" && (
            <>
              <Field label="Who prepares it?">
                <select name="assigneeId" className="field" required defaultValue={assigneeId ?? ""}>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}, {ROLE_LABEL[p.role as Role]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Deadline">
                <input type="date" name="dueDate" min={today} required className="field" />
              </Field>
              {released && <Check name="hold" defaultChecked label="Stop building from the present revision" hint="Leave unticked if the present revision is still safe to use in the meantime." />}
            </>
          )}
          <Field label={open === "yes" ? "Note" : "Reason"}>
            <textarea name="note" className="field !min-h-20" required={open === "no"} maxLength={2000} />
          </Field>
          <Actions busy={busy} label={open === "yes" ? "Authorise" : "Decline"} onCancel={() => setOpen(null)} />
        </form>
      </Dialog>
    </span>
  );
}

export function DependencyEditor({ id, current }: { id: string; current: { id: string; label: string }[] }) {
  const { run, busy } = useAction();
  const [pick, setPick] = useState<Picked | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Change dependencies" note="Choose which drawings must be ready before this one can proceed." trigger={<Button size="sm" variant="secondary">Change</Button>}>
      <ul className="mb-4 grid gap-1.5">
        {current.map((c) => (
          <li key={c.id} className="flex items-center justify-between rounded-xl bg-card py-1 pr-1 pl-3">
            {c.label}
            <IconButton label={`Remove ${c.label}`} className="size-8 bg-transparent" disabled={busy} onClick={() => run(() => api(`/api/items/${id}/dependencies`, { method: "DELETE", body: { dependsOnId: c.id } }), "Dependency removed")}>
              <X className="!size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!pick) return;
          if ((await run(() => api(`/api/items/${id}/dependencies`, { body: { dependsOnId: pick.id } }).then(() => true), "Dependency added")) === true) setPick(null);
        }}
      >
        <ItemPicker value={pick} onChange={setPick} exclude={[id, ...current.map((c) => c.id)]} />
        <Actions busy={busy} disabled={!pick} label="Add" />
      </form>
    </Dialog>
  );
}

type Editable = { id: string; version: number; title: string; tower: string; floor: string; drawingType: string; priority: string; workPackageId: string | null; reviewerId: string | null; approved: boolean; hasDrawing: boolean; discipline: string };
export function EditItem({ item, facets }: { item: Editable; facets: Facets }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  return (
    <Dialog wide open={open} onOpenChange={setOpen} title="Edit details" trigger={<Button variant="secondary"><Pencil /> Edit</Button>}>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
          const body = { ...f, workPackageId: f.workPackageId || null, ...(item.hasDrawing ? { reviewerId: f.reviewerId || null } : {}), version: item.version };
          if ((await run(() => api(`/api/items/${item.id}`, { method: "PATCH", body }).then(() => true), "Saved")) === true) setOpen(false);
        }}
      >
        <Field label="Title" className="sm:col-span-2" hint={item.approved ? "The title of an approved drawing is fixed." : undefined}>
          <input name="title" className="field read-only:bg-fill" defaultValue={item.title} readOnly={item.approved} required minLength={3} />
        </Field>
        <Field label="Tower or building">
          <input name="tower" className="field" defaultValue={item.tower} />
        </Field>
        <Field label="Floor or zone">
          <input name="floor" className="field" defaultValue={item.floor} />
        </Field>
        <Field label="Drawing type">
          <input name="drawingType" className="field" defaultValue={item.drawingType} />
        </Field>
        <Field label="Priority">
          <select name="priority" className="field" defaultValue={item.priority}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Work package">
          <select name="workPackageId" className="field" defaultValue={item.workPackageId ?? ""}>
            <option value="">None</option>
            {facets.packages.filter((p) => p.discipline === item.discipline).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        {item.hasDrawing && (
          <Field label="Reviewer">
            <select name="reviewerId" className="field" defaultValue={item.reviewerId ?? ""}>
              <option value="">First Architect on the project</option>
              {facets.people.filter((p) => ["architect", "structural", "mep"].includes(p.role)).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="sm:col-span-2">
          <Actions busy={busy} label="Save" onCancel={() => setOpen(false)} />
        </div>
      </form>
    </Dialog>
  );
}

/** Drafted by rule or AI, always read and sent by the Project Manager. */
export function FollowUpButton({ id, owner, size = "sm" }: { id: string; owner: string | null; size?: "sm" | "md" }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ text: string; mode: string } | null>(null);
  const start = () => {
    setOpen(true);
    if (!draft) api<{ text: string; mode: string }>("/api/ai/follow-up", { body: { itemId: id } }).then(setDraft, () => setDraft({ text: "", mode: "rules" }));
  };
  return (
    <>
      <Button size={size} variant="secondary" onClick={start} disabled={!owner}>
        <Send /> Follow up
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={`Follow up with ${owner ?? ""}`} note="They get a notification in SiteFlow and an email, if email is on.">
        <form
          onSubmit={async (e) => {
            const f = form(e);
            if (await run(() => api("/api/items/bulk", { body: { ids: [id], op: { type: "remind", message: f.message ?? "" } } }), "Follow-up sent")) setOpen(false);
          }}
        >
          {draft ? (
            <Field label="Message" hint={draft.mode === "ai" ? "Drafted by AI from project data. Check it before sending." : "Standard wording from project data. Change anything you like."}>
              <textarea name="message" className="field" rows={6} maxLength={1000} defaultValue={draft.text} autoFocus />
            </Field>
          ) : (
            <div className="h-40 animate-pulse rounded-xl bg-fill" role="status" aria-label="Preparing a draft" />
          )}
          <Actions busy={busy} disabled={!draft} label="Send" onCancel={() => setOpen(false)} />
        </form>
      </Dialog>
    </>
  );
}
