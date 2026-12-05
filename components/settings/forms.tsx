"use client";
import { Plus, Trash2, UserPlus } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Actions, Dialog } from "@/components/dialog";
import { Button, Card, CardHead, Check, Field, IconButton, Notice, Person } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { type Baseline, DEFAULT_SETTINGS, DISCIPLINE_LABEL, DISCIPLINES, type Discipline, type ProjectSettings, type RiskWeights, type Role, ROLE_LABEL, ROLES, TEMPLATE_KEYS, TEMPLATES } from "@/lib/domain";

const data = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return new FormData(e.currentTarget);
};
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => (str(f, k) === "" ? undefined : Number(str(f, k)));
function useSave() {
  const { run, busy } = useAction();
  return { busy, save: (body: unknown) => run(() => api("/api/settings", { method: "PATCH", body }), "Settings saved") };
}
function Form({ title, note, onSubmit, busy, children }: { title: string; note?: ReactNode; onSubmit: (f: FormData) => void; busy: boolean; children: ReactNode }) {
  return (
    <Card className="max-w-4xl">
      <CardHead title={title} note={note} />
      <form onSubmit={(e) => onSubmit(data(e))}>
        <div className="grid gap-5 sm:grid-cols-2">{children}</div>
        <Button type="submit" disabled={busy} className="mt-6">
          {busy ? "Saving" : "Save"}
        </Button>
      </form>
    </Card>
  );
}

export function GeneralForm({ org, logo, project, format }: { org: string; logo: string | null; project: { name: string; code: string; location: string; kind: string; phase: string; timezone: string }; format: string }) {
  const { busy, save } = useSave();
  const [img, setImg] = useState(logo);
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["Asia/Kolkata"];
  const read = (f?: File) => {
    if (!f) return;
    if (f.size > 200_000) return void toast.error("Use a logo smaller than 200 KB.");
    const r = new FileReader();
    r.onload = () => setImg(String(r.result));
    r.readAsDataURL(f);
  };
  return (
    <Form
      title="Company and project"
      busy={busy}
      onSubmit={(f) => save({ orgName: str(f, "orgName"), ...(img === logo ? {} : { logo: img }), project: { name: str(f, "name"), location: str(f, "location"), kind: str(f, "kind"), phase: str(f, "phase"), timezone: str(f, "timezone") }, settings: { numberingFormat: str(f, "format") } })}
    >
      <Field label="Company name">
        <input name="orgName" className="field" required defaultValue={org} />
      </Field>
      <div>
        <p className="mb-1.5 text-[13px] font-medium">Logo, shown on reports</p>
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview of a data URL */}
          {img && <img src={img} alt="Company logo" className="h-10 max-w-36 rounded-lg bg-white object-contain" />}
          <label className="inline-flex h-10 cursor-pointer items-center rounded-full border border-line px-4 text-sm font-medium focus-within:outline-2 hover:bg-workspace">
            {img ? "Change" : "Choose PNG or JPG"}
            <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
          </label>
          {img && (
            <Button variant="ghost" size="sm" onClick={() => setImg(null)}>
              Remove
            </Button>
          )}
        </div>
      </div>
      <Field label="Project name">
        <input name="name" className="field" required defaultValue={project.name} />
      </Field>
      <Field label="Project code" hint="Part of drawing numbers, so it is fixed.">
        <input className="field" readOnly value={project.code} />
      </Field>
      <Field label="Location">
        <input name="location" className="field" defaultValue={project.location} />
      </Field>
      <Field label="Kind of project">
        <input name="kind" className="field" defaultValue={project.kind} />
      </Field>
      <Field label="Phase">
        <input name="phase" className="field" defaultValue={project.phase} />
      </Field>
      <Field label="Timezone">
        <select name="timezone" className="field" defaultValue={project.timezone}>
          {[...new Set([project.timezone, ...zones])].map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
      </Field>
      <Field label="Drawing number format" className="sm:col-span-2" hint="Used only for numbers SiteFlow creates. Parts: {PROJECT} {TOWER} {FLOOR} {DISC} {SEQ4}. Imported numbers are never changed.">
        <input name="format" className="field" required defaultValue={format} />
      </Field>
    </Form>
  );
}

export function WorkflowForm({ policies }: { policies: ProjectSettings["policies"] }) {
  const { busy, save } = useSave();
  return (
    <Card>
      <CardHead title="Approval policy" note="The Architect's technical approval is always required. You can add to it, not replace it." />
      <form
        onSubmit={(e) => {
          const f = data(e);
          const list = TEMPLATE_KEYS.filter((t) => TEMPLATES[t].hasDrawing);
          void save({ settings: { policies: Object.fromEntries(list.map((t) => [t, { pmSignoff: f.has(`${t}-pm`), extraApprovals: (["structural", "mep"] as const).filter((r) => f.has(`${t}-${r}`)) }])) } });
        }}
      >
        <ul className="divide-y divide-line">
          {TEMPLATE_KEYS.filter((t) => TEMPLATES[t].hasDrawing).map((t) => (
            <li key={t} className="grid gap-x-6 gap-y-3 py-4 first:pt-0 sm:grid-cols-[1.1fr_1fr]">
              <div>
                <p className="font-medium">{TEMPLATES[t].name}</p>
                <p className="text-[13px] text-muted">{TEMPLATES[t].hint}</p>
              </div>
              <div className="grid content-start gap-2">
                <Check name={`${t}-pm`} label="PM sign-off before issue" defaultChecked={!!policies[t]?.pmSignoff} />
                {t !== "structural" && <Check name={`${t}-structural`} label="Structural Consultant also approves" defaultChecked={policies[t]?.extraApprovals?.includes("structural")} />}
                {t !== "mep" && <Check name={`${t}-mep`} label="MEP Engineer also approves" defaultChecked={policies[t]?.extraApprovals?.includes("mep")} />}
              </div>
            </li>
          ))}
        </ul>
        <Button type="submit" disabled={busy} className="mt-4">
          Save
        </Button>
      </form>
    </Card>
  );
}

export function PackagesForm({ rows }: { rows: { id: string; name: string; discipline: string }[] }) {
  const { run, busy } = useAction();
  return (
    <Card>
      <CardHead title="Work packages" />
      <ul className="mb-4 grid gap-1">
        {rows.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 rounded-xl bg-workspace py-1 pr-1 pl-3">
            <span>
              {p.name} <span className="text-[13px] text-muted">{DISCIPLINE_LABEL[p.discipline as Discipline]}</span>
            </span>
            <IconButton label={`Remove ${p.name}`} disabled={busy} className="size-8 bg-transparent" onClick={() => run(() => api("/api/settings/packages", { method: "DELETE", body: { id: p.id } }), "Package removed")}>
              <Trash2 className="!size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
      <form
        className="grid gap-3"
        onSubmit={async (e) => {
          const el = e.currentTarget;
          const f = data(e);
          if (await run(() => api("/api/settings/packages", { body: { code: str(f, "code"), name: str(f, "name"), discipline: str(f, "discipline") } }), "Package added")) el.reset();
        }}
      >
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <input name="code" required maxLength={20} className="field" placeholder="Code" aria-label="Package code" />
          <input name="name" required minLength={2} maxLength={80} className="field" placeholder="Name" aria-label="Package name" />
        </div>
        <div className="flex gap-2">
          <select name="discipline" className="field" aria-label="Discipline">
            {DISCIPLINES.map((d) => (
              <option key={d} value={d}>
                {DISCIPLINE_LABEL[d]}
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary" disabled={busy}>
            <Plus /> Add
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function MembersForm({ members, me }: { members: { id: string; name: string; email: string; role: Role; open: number }[]; me: string }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  return (
    <Card className="max-w-4xl">
      <CardHead
        title="Project members"
        note="Several people can hold the same role. Access follows membership and changes at once."
        action={
          <Dialog open={open} onOpenChange={setOpen} title="Add a member" note="They can be given work and notifications straight away. Signing in needs the sign-in method of your own installation." trigger={<Button size="sm"><UserPlus /> Add</Button>}>
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                const f = data(e);
                if (await run(() => api("/api/settings/members", { body: { name: str(f, "name"), email: str(f, "email"), role: str(f, "role") } }), "Member added")) setOpen(false);
              }}
            >
              <Field label="Name">
                <input name="name" required minLength={2} className="field" autoComplete="off" />
              </Field>
              <Field label="Email">
                <input name="email" type="email" required className="field" autoComplete="off" />
              </Field>
              <Field label="Role">
                <select name="role" className="field">
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </Field>
              <Actions busy={busy} label="Add member" onCancel={() => setOpen(false)} />
            </form>
          </Dialog>
        }
      />
      <ul className="divide-y divide-line">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
            <span className="min-w-0 flex-1 basis-56">
              <Person name={m.name} size={38} sub={m.email} />
            </span>
            <span className="w-44">{ROLE_LABEL[m.role]}</span>
            <span className="tabular w-24 text-[13px] text-muted">{m.open} open</span>
            <IconButton label={`Remove ${m.name}`} disabled={busy || m.id === me} className="size-9 bg-transparent disabled:opacity-25" onClick={() => run(() => api("/api/settings/members", { method: "DELETE", body: { id: m.id } }), "Member removed")}>
              <Trash2 className="!size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function RemindersForm({ s }: { s: ProjectSettings }) {
  const { busy, save } = useSave();
  return (
    <Form
      title="Reminders and working time"
      note="Changes apply to open work as well."
      busy={busy}
      onSubmit={(f) => {
        const list = (k: string) => str(f, k).split(/[\s,]+/).filter(Boolean);
        void save({
          settings: {
            ackSlaHours: num(f, "ack"),
            reviewSlaHours: num(f, "review"),
            dueReminderDays: num(f, "due"),
            remindOnDueDate: f.has("onDay"),
            escalateAfterDays: list("escalate").map(Number),
            workingDays: f.getAll("day").map(Number),
            holidays: list("holidays"),
            quietHours: f.has("quiet") ? { start: num(f, "qs"), end: num(f, "qe") } : null,
            meeting: { weekday: num(f, "weekday"), time: str(f, "time") },
            weeklyReport: f.has("weekly"),
            dailyReport: f.has("daily"),
          },
        });
      }}
    >
      <Field label="Acknowledge within (hours)">
        <input name="ack" type="number" min={1} max={240} required className="field" defaultValue={s.ackSlaHours} />
      </Field>
      <Field label="Review within (hours)">
        <input name="review" type="number" min={1} max={480} required className="field" defaultValue={s.reviewSlaHours} />
      </Field>
      <Field label="Remind before a deadline (days)" hint="0 switches it off.">
        <input name="due" type="number" min={0} max={30} required className="field" defaultValue={s.dueReminderDays} />
      </Field>
      <Field label="Tell the Project Manager when overdue by (days)" hint="For example: 1, 3, 7. Each step is sent once.">
        <input name="escalate" className="field" defaultValue={s.escalateAfterDays.join(", ")} pattern="[0-9, ]*" />
      </Field>
      <Check name="onDay" label="Also remind on the deadline day" defaultChecked={s.remindOnDueDate} />
      <span />
      <fieldset className="sm:col-span-2">
        <legend className="mb-2 text-[13px] font-medium">Working days</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {DAYS.map((d, i) => (
            <Check key={d} name="day" value={i} label={d} defaultChecked={s.workingDays.includes(i)} />
          ))}
        </div>
      </fieldset>
      <Field label="Holidays" className="sm:col-span-2" hint="One date per line, as 2027-01-26. No reminder falls on them.">
        <textarea name="holidays" rows={3} className="field" defaultValue={s.holidays.join("\n")} />
      </Field>
      <div className="grid gap-3">
        <Check name="quiet" label="No email at night" defaultChecked={!!s.quietHours} />
        <div className="flex items-center gap-2 text-[13px]">
          from <input name="qs" aria-label="From hour" type="number" min={0} max={23} className="field !w-20" defaultValue={s.quietHours?.start ?? 21} /> to <input name="qe" aria-label="To hour" type="number" min={0} max={23} className="field !w-20" defaultValue={s.quietHours?.end ?? 8} /> h
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[13px] font-medium">Weekly coordination meeting</p>
        <div className="flex gap-2">
          <select name="weekday" aria-label="Weekday" className="field" defaultValue={s.meeting.weekday}>
            {DAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
          <input name="time" aria-label="Time" type="time" required className="field" defaultValue={s.meeting.time} />
        </div>
      </div>
      <Check name="weekly" label="Weekly summary to the Project Manager" hint="On the morning of the meeting day" defaultChecked={s.weeklyReport} />
      <Check name="daily" label="Daily summary to the Project Manager" hint="At 18:30 on working days" defaultChecked={s.dailyReport} />
    </Form>
  );
}

const WEIGHTS: [keyof RiskWeights, string][] = [
  ["overduePerDay", "Each day overdue, up to 7 days"],
  ["perDependent", "Each drawing waiting for it, up to 6"],
  ["ackDelay", "Not acknowledged in time"],
  ["reviewStage", "Review longer than agreed"],
  ["priority", "High priority (critical counts one and a half times)"],
  ["dueSoon", "Deadline within 2 days"],
  ["openRfi", "Each open site query, up to 2"],
];
export function RiskForm({ w }: { w: RiskWeights }) {
  const { busy, save } = useSave();
  return (
    <Form title="Risk score" note="Points are added up to a maximum of 100. 25 is high, 50 is critical." busy={busy} onSubmit={(f) => save({ settings: { riskWeights: Object.fromEntries(WEIGHTS.map(([k]) => [k, num(f, k)])) } })}>
      {WEIGHTS.map(([k, l]) => (
        <Field key={k} label={l} hint={`Standard: ${DEFAULT_SETTINGS.riskWeights[k]}`}>
          <input name={k} type="number" min={0} max={50} step={0.5} required className="field" defaultValue={w[k]} />
        </Field>
      ))}
    </Form>
  );
}

export function BaselineForm({ b }: { b: Baseline | null }) {
  const { busy, save } = useSave();
  const fields: [Exclude<keyof Baseline, "source">, string][] = [
    ["waitingDays", "Days until work starts on a drawing"],
    ["approvalDays", "Days from first submission to approval"],
    ["followUpsPerWeek", "Follow-ups sent by hand per week"],
    ["overdueCount", "Overdue drawings at a typical moment"],
    ["minutesPerFollowUp", "Minutes one follow-up takes"],
    ["minutesPerReport", "Minutes one report takes to prepare"],
  ];
  return (
    <div className="grid gap-3">
      <Notice className="max-w-4xl">Enter figures from before you used SiteFlow. The Business impact page compares against them. Leave out what you do not know.</Notice>
      <Form title="Your figures before SiteFlow" busy={busy} onSubmit={(f) => save({ settings: { baseline: str(f, "source") ? { source: str(f, "source"), ...Object.fromEntries(fields.map(([k]) => [k, num(f, k)])) } : null } })}>
        <Field label="Where do these figures come from?" className="sm:col-span-2" hint="Shown next to every comparison. Leave empty to remove the baseline.">
          <input name="source" className="field" defaultValue={b?.source} placeholder="For example: Excel register, July to September 2026" />
        </Field>
        {fields.map(([k, l]) => (
          <Field key={k} label={l}>
            <input name={k} type="number" min={0} step="any" className="field" defaultValue={b?.[k]} />
          </Field>
        ))}
      </Form>
    </div>
  );
}
