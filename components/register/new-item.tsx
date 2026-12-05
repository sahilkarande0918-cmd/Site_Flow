"use client";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Actions, Dialog } from "@/components/dialog";
import { ItemPicker, type Picked } from "@/components/item-picker";
import { Button, Check, Field, IconButton } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { DISCIPLINE_LABEL, DISCIPLINES, type Discipline, PRIORITIES, PRIORITY_LABEL, SERVICES, TEMPLATE_KEYS, type TemplateKey, TEMPLATES } from "@/lib/domain";
import type { Facets } from "@/server/register";

type Follow = { on: boolean; template: "structural" | "mep"; service?: string; title: string; assigneeId: string; dueDate: string };
const blank: Follow[] = [
  { on: false, template: "structural", title: "", assigneeId: "", dueDate: "" },
  { on: false, template: "mep", service: "EL", title: "", assigneeId: "", dueDate: "" },
];

export function NewItemDialog({ facets, initial }: { facets: Facets; initial: boolean }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const [open, setOpen] = useState(initial);
  const [template, setTemplate] = useState<TemplateKey>("architectural");
  const [disc, setDisc] = useState<Discipline>("ARC");
  const [deps, setDeps] = useState<Picked[]>([]);
  const [follow, setFollow] = useState(blank);
  const [mode, setMode] = useState("parallel");
  const t = TEMPLATES[template];
  const discipline = t.discipline ?? disc;
  const people = (roles: string[]) => facets.people.filter((p) => roles.includes(p.role));
  const makers = template === "site_task" ? facets.people : template === "independent_review" ? people(["architect", "structural", "mep"]) : people([{ ARC: "architect", STR: "structural", MEP: "mep" }[discipline]]);
  const close = (o: boolean) => {
    setOpen(o);
    if (!o && initial) router.replace("/drawings", { scroll: false });
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v !== "")) as Record<string, string>;
    const followOns = follow
      .filter((x) => x.on)
      .map((x) => ({ template: x.template, discipline: x.template === "mep" ? "MEP" : "STR", service: x.template === "mep" ? x.service : null, title: x.title || `${f.title} (${x.template === "mep" ? SERVICES[x.service as keyof typeof SERVICES].toLowerCase() : "structural"})`, tower: f.tower ?? "", floor: f.floor ?? "", assigneeId: x.assigneeId || null, dueDate: x.dueDate || null, priority: f.priority }));
    const made = await run(
      () => api<{ id: string; label: string }[]>("/api/items", { body: { ...f, template, discipline, dependsOn: deps.map((d) => d.id), followOns, followMode: mode, send: f.send === "on" } }),
      (r) => `${r.map((x) => x.label).join(", ")} created`,
    );
    if (made) {
      setOpen(false);
      setDeps([]);
      setFollow(blank);
      router.push(`/drawings/${made[0]!.id}`);
    }
  }
  return (
    <Dialog wide open={open} onOpenChange={close} title="New work item" note={t.hint} trigger={<Button><Plus /> New work item</Button>}>
      <form onSubmit={submit} className="grid gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Workflow">
            <select className="field" value={template} onChange={(e) => setTemplate(e.target.value as TemplateKey)}>
              {TEMPLATE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {TEMPLATES[k].name}
                </option>
              ))}
            </select>
          </Field>
          {t.discipline ? (
            t.discipline === "MEP" && (
              <Field label="Service">
                <select name="service" className="field" defaultValue="EL">
                  {Object.entries(SERVICES).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </Field>
            )
          ) : (
            <Field label="Discipline">
              <select className="field" value={disc} onChange={(e) => setDisc(e.target.value as Discipline)}>
                {DISCIPLINES.map((d) => (
                  <option key={d} value={d}>
                    {DISCIPLINE_LABEL[d]}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Title" className="sm:col-span-2">
            <input name="title" required minLength={3} maxLength={200} className="field" placeholder="For example: Tower 1 sixth floor plan" />
          </Field>
          {t.hasDrawing && (
            <Field label="Drawing number" className="sm:col-span-2" hint="Leave empty to create one in the project's format.">
              <input name="drawingNumber" maxLength={80} className="field" />
            </Field>
          )}
          <Field label="Tower or building">
            <input name="tower" list="towers" maxLength={40} className="field" />
          </Field>
          <Field label="Floor or zone">
            <input name="floor" list="floors" maxLength={40} className="field" />
          </Field>
          <datalist id="towers">{facets.towers.map((x) => <option key={x} value={x} />)}</datalist>
          <datalist id="floors">{facets.floors.map((x) => <option key={x} value={x} />)}</datalist>
          <Field label="Responsible person">
            <select name="assigneeId" className="field" key={discipline + template} defaultValue={makers[0]?.id ?? ""}>
              <option value="">Decide later</option>
              {makers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          {t.hasDrawing && (
            <Field label="Reviewer">
              <select name="reviewerId" className="field" defaultValue={people(["architect"])[0]?.id ?? ""}>
                {(template === "independent_review" ? people(["architect", "structural", "mep"]) : people(["architect"])).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Deadline">
            <input type="date" name="dueDate" className="field" />
          </Field>
          <Field label="Priority">
            <select name="priority" className="field" defaultValue="normal">
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Work package">
            <select name="workPackageId" className="field" key={discipline} defaultValue="">
              <option value="">None</option>
              {facets.packages.filter((p) => p.discipline === discipline).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Drawing type">
            <input name="drawingType" maxLength={80} className="field" placeholder="Floor plan, section, detail" />
          </Field>
        </div>

        <div>
          <p className="mb-1.5 text-[13px] font-medium">Must wait for these drawings</p>
          {deps.map((d) => (
            <div key={d.id} className="mb-1.5 flex items-center gap-2 rounded-xl bg-card py-1 pr-1 pl-3">
              <span className="min-w-0 flex-1 truncate">
                {d.label} <span className="text-muted">{d.title}</span>
              </span>
              <IconButton label={`Remove ${d.label}`} className="size-8 bg-transparent" onClick={() => setDeps(deps.filter((x) => x.id !== d.id))}>
                <Trash2 className="!size-4" />
              </IconButton>
            </div>
          ))}
          <ItemPicker value={null} onChange={(p) => p && setDeps([...deps, p])} exclude={deps.map((d) => d.id)} />
        </div>

        {template === "architectural" && (
          <fieldset className="rounded-2xl bg-fill p-4">
            <legend className="sr-only">Follow-on drawings</legend>
            <p className="font-medium">Create the drawings that follow</p>
            <p className="mb-3 text-[13px] text-muted">They are linked and can start once this drawing is shared.</p>
            <div className="grid gap-3">
              {follow.map((x, i) => {
                const set = (c: Partial<Follow>) => setFollow(follow.map((y, n) => (n === i ? { ...y, ...c } : y)));
                const list = people([x.template]);
                return (
                  <div key={x.template} className="rounded-xl bg-card p-3">
                    <Check label={x.template === "mep" ? "MEP drawing" : "Structural drawing"} checked={x.on} onChange={(e) => set({ on: e.target.checked, assigneeId: x.assigneeId || (list[0]?.id ?? "") })} />
                    {x.on && (
                      <div className="mt-3 grid gap-3 sm:grid-cols-3">
                        <input aria-label="Title" className="field" placeholder="Title, or leave empty" value={x.title} onChange={(e) => set({ title: e.target.value })} />
                        <select aria-label="Responsible person" className="field" value={x.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
                          <option value="">Decide later</option>
                          {list.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <input aria-label="Deadline" type="date" className="field" value={x.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
                        {x.template === "mep" && (
                          <select aria-label="Service" className="field" value={x.service} onChange={(e) => set({ service: e.target.value })}>
                            {Object.entries(SERVICES).map(([k, l]) => (
                              <option key={k} value={k}>
                                {l}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {follow.every((x) => x.on) && (
              <Field label="Order of work" className="mt-3">
                <select className="field" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="parallel">Structural and MEP work side by side</option>
                  <option value="sequential">MEP starts after structural</option>
                </select>
              </Field>
            )}
          </fieldset>
        )}
        <Field label="Instructions">
          <textarea name="instructions" className="field" maxLength={1000} />
        </Field>
        <Check name="send" defaultChecked label="Send to the responsible person now" hint="Otherwise it stays a draft that only you work on." />
        <Actions busy={busy} label="Create" onCancel={() => close(false)} />
      </form>
    </Dialog>
  );
}
