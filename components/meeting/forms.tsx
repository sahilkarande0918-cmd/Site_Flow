"use client";
import { CalendarPlus, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Actions, Dialog } from "@/components/dialog";
import { ItemPicker, type Picked } from "@/components/item-picker";
import { Badge, Button, Field, IconButton } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import type { ActionSuggestion } from "@/server/ai/assistant";
import type { AgendaSection } from "@/server/db";

type People = { id: string; name: string }[];
const PersonSelect = ({ people, ...p }: { people: People } & React.ComponentProps<"select">) => (
  <select className="field" {...p}>
    <option value="">No owner</option>
    {people.map((x) => (
      <option key={x.id} value={x.id}>
        {x.name}
      </option>
    ))}
  </select>
);

export function ScheduleMeeting({ date, time }: { date: string; time: string }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Schedule a meeting" note="Everyone on the project is told a day before, with the agenda." trigger={<Button><CalendarPlus /> Schedule meeting</Button>}>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const m = await run(() => api<{ id: string }>("/api/meetings", { body: Object.fromEntries(new FormData(e.currentTarget)) }), "Meeting scheduled");
          if (m) router.push(`/meetings/${m.id}`);
        }}
      >
        <Field label="Title" className="sm:col-span-2">
          <input name="title" className="field" required minLength={3} defaultValue="Weekly coordination meeting" />
        </Field>
        <Field label="Date">
          <input name="date" type="date" className="field" required defaultValue={date} />
        </Field>
        <Field label="Time">
          <input name="time" type="time" className="field" required defaultValue={time} />
        </Field>
        <Field label="Place or call link" className="sm:col-span-2">
          <input name="location" className="field" maxLength={200} defaultValue="Site office" />
        </Field>
        <div className="sm:col-span-2">
          <Actions busy={busy} label="Schedule" onCancel={() => setOpen(false)} />
        </div>
      </form>
    </Dialog>
  );
}

export function MeetingStatus({ id, status }: { id: string; status: string }) {
  const { run, busy } = useAction();
  const set = (s: string, msg: string) => run(() => api(`/api/meetings/${id}`, { method: "PATCH", body: { status: s } }), msg);
  return status === "scheduled" ? (
    <>
      <Button disabled={busy} onClick={() => set("completed", "Marked as held")}>
        Mark as held
      </Button>
      <Button disabled={busy} variant="ghost" onClick={() => set("cancelled", "Meeting cancelled")}>
        Cancel meeting
      </Button>
    </>
  ) : (
    <Button disabled={busy} variant="ghost" onClick={() => set("scheduled", "Meeting reopened")}>
      Reopen
    </Button>
  );
}

/** Saved on request, with a warning mark while there are unsaved words. */
export function NotesEditor({ id, notes }: { id: string; notes: string }) {
  const { run, busy } = useAction();
  const [v, setV] = useState(notes);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => api(`/api/meetings/${id}`, { method: "PATCH", body: { notes: v } }), "Notes saved");
      }}
    >
      <textarea value={v} onChange={(e) => setV(e.target.value)} rows={7} maxLength={20000} aria-label="Meeting notes" className="field" placeholder="Write what was discussed. One sentence per point works best." />
      <div className="mt-2 flex items-center justify-between">
        <span className="text-xs text-muted">{v !== notes && "Not saved yet"}</span>
        <Button type="submit" size="sm" variant={v === notes ? "secondary" : "primary"} disabled={busy || v === notes}>
          Save notes
        </Button>
      </div>
    </form>
  );
}

export function SuggestActions({ id, notes, people, ai }: { id: string; notes: string; people: People; ai: boolean }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<(ActionSuggestion & { on: boolean })[] | null>(null);
  const [mode, setMode] = useState("");
  const load = async () => {
    setOpen(true);
    setList(null);
    try {
      const r = await api<{ items: ActionSuggestion[]; mode: string }>("/api/ai/actions", { body: { notes } });
      setList(r.items.map((i) => ({ ...i, on: true })));
      setMode(r.mode);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No suggestion available.");
      setOpen(false);
    }
  };
  const set = (i: number, c: Partial<ActionSuggestion & { on: boolean }>) => setList(list!.map((x, n) => (n === i ? { ...x, ...c } : x)));
  const chosen = list?.filter((x) => x.on && x.body.trim().length > 2) ?? [];
  return (
    <div className="mt-4 border-t border-line pt-4">
      <Button size="sm" variant="secondary" onClick={load}>
        <Sparkles /> Find actions in the notes
      </Button>
      <Dialog wide open={open} onOpenChange={setOpen} title="Suggested actions" note="Nothing is created until you confirm. Check the owner and date of each one.">
        {!list ? (
          <div className="h-48 animate-pulse rounded-2xl bg-fill" role="status" aria-label="Reading the notes" />
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const entries = chosen.map((x) => ({ kind: "action", body: x.body, ownerId: x.ownerId || null, dueDate: x.dueDate || null }));
              if (await run(() => api(`/api/meetings/${id}`, { body: { entries } }), `${entries.length} added`)) setOpen(false);
            }}
          >
            <Badge tone={mode === "ai" ? "pending" : "neutral"}>{mode === "ai" ? "Suggested by AI from your notes" : ai ? "Picked by rule, AI was not available" : "Picked by rule. AI is not connected"}</Badge>
            <ul className="mt-3 grid gap-2">
              {list.map((x, i) => (
                <li key={i} className="grid items-center gap-2 rounded-2xl bg-card p-3 sm:grid-cols-[auto_1fr_170px_150px]">
                  <input type="checkbox" aria-label="Include" className="size-[18px] accent-ink" checked={x.on} onChange={(e) => set(i, { on: e.target.checked })} />
                  <input aria-label="Action" className="field" value={x.body} onChange={(e) => set(i, { body: e.target.value })} />
                  <PersonSelect people={people} aria-label="Owner" value={x.ownerId ?? ""} onChange={(e) => set(i, { ownerId: e.target.value })} />
                  <input aria-label="Due" type="date" className="field" value={x.dueDate ?? ""} onChange={(e) => set(i, { dueDate: e.target.value })} />
                </li>
              ))}
            </ul>
            {!list.length && <p className="py-8 text-center text-muted">No action was found in the notes.</p>}
            <Actions busy={busy} disabled={!chosen.length} label={`Add ${chosen.length}`} onCancel={() => setOpen(false)} />
          </form>
        )}
      </Dialog>
    </div>
  );
}

export function AddEntry({ id, kind, people, today }: { id: string; kind: "decision" | "action"; people: People; today: string }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  const [item, setItem] = useState<Picked | null>(null);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={kind === "action" ? "Add an action" : "Record a decision"} trigger={<Button size="sm" variant="secondary"><Plus /> Add</Button>}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
          const entry = { kind, body: f.body, ownerId: f.ownerId || null, dueDate: f.dueDate || null, workItemId: item?.id ?? null };
          if (await run(() => api(`/api/meetings/${id}`, { body: { entries: [entry] } }), kind === "action" ? "Action added" : "Decision recorded")) {
            setOpen(false);
            setItem(null);
          }
        }}
      >
        <Field label={kind === "action" ? "What has to be done?" : "What was decided?"}>
          <textarea name="body" required minLength={3} maxLength={1000} className="field !min-h-20" autoFocus />
        </Field>
        {kind === "action" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner">
              <PersonSelect people={people} name="ownerId" defaultValue="" />
            </Field>
            <Field label="Due">
              <input type="date" name="dueDate" min={today} className="field" />
            </Field>
          </div>
        )}
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Related drawing</p>
          <ItemPicker value={item} onChange={setItem} />
        </div>
        <Actions busy={busy} label="Add" onCancel={() => setOpen(false)} />
      </form>
    </Dialog>
  );
}

export function ActionTick({ id, done, disabled, label }: { id: string; done: boolean; disabled: boolean; label: string }) {
  const { run, busy } = useAction();
  return <input type="checkbox" aria-label={`Done: ${label}`} checked={done} disabled={disabled || busy} onChange={(e) => run(() => api(`/api/meeting-entries/${id}`, { method: "PATCH", body: { done: e.target.checked } }), e.target.checked ? "Action completed" : "Action reopened")} className="mt-0.5 size-[18px] shrink-0 accent-ink" />;
}

export function AgendaEditor({ id, agenda, edited }: { id: string; agenda: AgendaSection[]; edited: boolean }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(agenda);
  const section = (i: number, c: Partial<AgendaSection>) => setList(list.map((s, n) => (n === i ? { ...s, ...c } : s)));
  return (
    <span className="flex gap-2">
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => api(`/api/meetings/${id}`, { method: "PATCH", body: { rebuildAgenda: true } }), edited ? "Agenda written again, your edits were replaced" : "Agenda is up to date")}>
        <RefreshCw /> {agenda.length ? "Update" : "Prepare now"}
      </Button>
      <Dialog
        wide
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setList(agenda);
        }}
        title="Edit agenda"
        note="Once edited, it is no longer replaced automatically. Use Update to write it again from project data."
        trigger={<Button size="sm" variant="secondary">Edit</Button>}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const clean = list.map((s) => ({ ...s, items: s.items.filter((i) => i.text.trim()) })).filter((s) => s.items.length);
            if (await run(() => api(`/api/meetings/${id}`, { method: "PATCH", body: { agenda: clean } }), "Agenda saved")) setOpen(false);
          }}
          className="grid gap-5"
        >
          {list.map((s, i) => (
            <fieldset key={i} className="grid gap-1.5">
              <input aria-label="Section title" className="field !border-transparent !bg-transparent !px-0 font-semibold" value={s.title} onChange={(e) => section(i, { title: e.target.value })} />
              {s.items.map((x, n) => (
                <span key={n} className="flex gap-1.5">
                  <input aria-label="Point" className="field" value={x.text} onChange={(e) => section(i, { items: s.items.map((y, m) => (m === n ? { ...y, text: e.target.value } : y)) })} />
                  <IconButton label="Remove point" onClick={() => section(i, { items: s.items.filter((_, m) => m !== n) })}>
                    <Trash2 className="!size-4" />
                  </IconButton>
                </span>
              ))}
              <button type="button" className="w-fit py-1 text-[13px] text-muted underline hover:text-ink" onClick={() => section(i, { items: [...s.items, { text: "" }] })}>
                Add a point
              </button>
            </fieldset>
          ))}
          <Button variant="secondary" className="w-fit" onClick={() => setList([...list, { key: `own-${list.length}`, title: "Other points", items: [{ text: "" }] }])}>
            <Plus /> Add a section
          </Button>
          <Actions busy={busy} label="Save agenda" onCancel={() => setOpen(false)} />
        </form>
      </Dialog>
    </span>
  );
}
