import type { Discipline, Priority, Status, TemplateKey } from "@/lib/domain";
import { rng } from "./drawing";

// The fixed content of the demo project: 150 work items, their dependencies and how far each has come.
// Deterministic and free of dates, so the sample PDFs can be generated once and shared by every workspace.

export type DemoItem = {
  key: string;
  template: TemplateKey;
  discipline: Discipline;
  service: string | null;
  pkg: string;
  tower: string;
  floor: string;
  type: string;
  title: string;
  number: string | null;
  dependsOn: string[];
  status: Status;
  /** Correction rounds before approval, or so far. */
  corrections: number;
  /** An earlier approved revision was issued, then superseded after a site query. */
  reissued: boolean;
  shared: boolean;
  priority: Priority;
  /** Days until the deadline from today. Negative is overdue. */
  due: number;
  /** Days the present owner has had it. */
  waiting: number;
  delayReason: string | null;
  /** Highest revision that has a file, or -1. */
  files: number;
};

export const PACKAGES: { code: string; name: string; discipline: Discipline }[] = [
  { code: "ARC-P", name: "Plans and layouts", discipline: "ARC" },
  { code: "ARC-D", name: "Elevations and details", discipline: "ARC" },
  { code: "STR-F", name: "Foundations and cores", discipline: "STR" },
  { code: "STR-S", name: "Slabs, beams and columns", discipline: "STR" },
  { code: "MEP-EL", name: "Electrical", discipline: "MEP" },
  { code: "MEP-PL", name: "Plumbing and drainage", discipline: "MEP" },
  { code: "MEP-ME", name: "Mechanical ventilation", discipline: "MEP" },
];

const TOWERS = ["T1", "T2"];
const FLOORS = ["L01", "L02", "L03", "L04", "L05"];
const floorName = (f: string) => ({ L01: "first", L02: "second", L03: "third", L04: "fourth", L05: "fifth" })[f] ?? f;

type Raw = Omit<DemoItem, "status" | "corrections" | "reissued" | "shared" | "priority" | "due" | "waiting" | "delayReason" | "files" | "number"> & { stage: number };

function skeleton(): Raw[] {
  const out: Raw[] = [];
  const add = (key: string, d: Discipline, pkg: string, tower: string, floor: string, type: string, title: string, deps: string[], stage: number, service: string | null = null) =>
    out.push({ key, template: ({ ARC: "architectural", STR: "structural", MEP: "mep" } as const)[d], discipline: d, service, pkg, tower, floor, type, title, dependsOn: deps, stage });
  TOWERS.forEach((t, ti) => {
    add(`${t}-elev`, "ARC", "ARC-D", t, "ALL", "Elevation", `Tower ${t} front and side elevations`, [], 0);
    add(`${t}-sect`, "ARC", "ARC-D", t, "ALL", "Section", `Tower ${t} building sections`, [], 0);
    add(`${t}-raft`, "STR", "STR-F", t, "B1", "Foundation", `Tower ${t} raft foundation plan`, [`${t}-sect`], 0);
    add(`${t}-pile`, "STR", "STR-F", t, "B1", "Foundation", `Tower ${t} pile layout`, [`${t}-sect`], 0);
    add(`${t}-lift`, "STR", "STR-F", t, "ALL", "Core", `Tower ${t} lift core and shear walls`, [`${t}-sect`], 1);
    add(`${t}-stair`, "STR", "STR-F", t, "ALL", "Staircase", `Tower ${t} staircase reinforcement`, [`${t}-lift`], 1);
    add(`${t}-riser`, "MEP", "MEP-EL", t, "ALL", "Riser", `Tower ${t} electrical riser diagram`, [`${t}-sect`], 1, "EL");
    add(`${t}-stack`, "MEP", "MEP-PL", t, "ALL", "Riser", `Tower ${t} plumbing stack diagram`, [`${t}-sect`], 1, "PL");
    add(`${t}-shaft`, "MEP", "MEP-ME", t, "ALL", "Riser", `Tower ${t} ventilation shaft details`, [`${t}-sect`], 2, "ME");
    FLOORS.forEach((f, fi) => {
      const c = `${t}-${f}`;
      const s = (fi + ti * 1.4) * 0.72; // Tower 2 follows Tower 1
      const n = floorName(f);
      add(`${c}-plan`, "ARC", "ARC-P", t, f, "Floor plan", `Tower ${t} ${n} floor plan`, [], s);
      add(`${c}-rcp`, "ARC", "ARC-P", t, f, "Ceiling plan", `Tower ${t} ${n} floor ceiling plan`, [`${c}-plan`], s + 0.5);
      add(`${c}-door`, "ARC", "ARC-D", t, f, "Schedule", `Tower ${t} ${n} floor door and window schedule`, [`${c}-plan`], s + 0.6);
      add(`${c}-toil`, "ARC", "ARC-D", t, f, "Detail", `Tower ${t} ${n} floor toilet and kitchen details`, [`${c}-plan`], s + 0.8);
      add(`${c}-col`, "STR", "STR-S", t, f, "Column layout", `Tower ${t} ${n} floor column layout`, [`${c}-plan`], s + 0.7);
      add(`${c}-slab`, "STR", "STR-S", t, f, "Slab layout", `Tower ${t} ${n} floor slab and beam layout`, [`${c}-plan`], s + 0.9);
      add(`${c}-beam`, "STR", "STR-S", t, f, "Reinforcement", `Tower ${t} ${n} floor beam reinforcement`, [`${c}-slab`], s + 1.3);
      add(`${c}-light`, "MEP", "MEP-EL", t, f, "Lighting", `Tower ${t} ${n} floor lighting layout`, [`${c}-slab`, `${c}-rcp`], s + 1.5, "EL");
      add(`${c}-power`, "MEP", "MEP-EL", t, f, "Power", `Tower ${t} ${n} floor power and data layout`, [`${c}-plan`], s + 1.2, "EL");
      add(`${c}-water`, "MEP", "MEP-PL", t, f, "Water supply", `Tower ${t} ${n} floor water supply layout`, [`${c}-slab`], s + 1.6, "PL");
      add(`${c}-drain`, "MEP", "MEP-PL", t, f, "Drainage", `Tower ${t} ${n} floor drainage layout`, [`${c}-slab`], s + 1.6, "PL");
      add(`${c}-vent`, "MEP", "MEP-ME", t, f, "Ventilation", `Tower ${t} ${n} floor ventilation layout`, [`${c}-slab`], s + 1.8, "ME");
    });
  });
  const tasks: [string, Discipline, string, string, number][] = [
    ["Confirm shaft opening sizes on site", "STR", "T1", "L02", 1],
    ["Mark sleeve positions before slab casting", "MEP", "T1", "L03", 2],
    ["Submit revised door hardware samples", "ARC", "T1", "L01", 0],
    ["Verify column starter alignment", "STR", "T2", "L01", 1],
    ["Coordinate electrical panel location with lobby design", "MEP", "T1", "ALL", 2],
    ["Confirm terrace waterproofing sequence", "ARC", "T2", "ALL", 3],
    ["Record as-built levels for raft", "STR", "T1", "B1", 0],
    ["Check ceiling void for duct crossing", "MEP", "T1", "L02", 1],
    ["Confirm façade bracket cast-in positions", "ARC", "T2", "L02", 2],
    ["Agree temporary power route", "MEP", "T2", "ALL", 1],
    ["Update site logistics layout", "ARC", "T1", "ALL", 0],
    ["Confirm lift pit waterproofing detail", "STR", "T2", "B1", 2],
  ];
  tasks.forEach(([title, d, tower, floor, stage], i) =>
    out.push({ key: `task-${i}`, template: "site_task", discipline: d, service: null, pkg: PACKAGES.find((p) => p.discipline === d)!.code, tower, floor, type: "Coordination", title, dependsOn: [], stage }),
  );
  return out;
}

/** Puts the two well-known sample numbers on the drawings the demo script refers to. */
const FIXED: Record<string, number> = { "T1-L01-plan": 1, "T1-L02-slab": 18, "T1-L02-light": 42, "T2-L03-water": 21 };

/** Hand-set situations the guided demonstration relies on. */
const SCRIPT: Record<string, Partial<DemoItem>> = {
  "T1-L02-plan": { status: "issued", shared: true, corrections: 0 },
  "T1-L02-rcp": { status: "awaiting_issue", shared: true },
  // The bottleneck: overdue with the Structural Consultant, four MEP drawings and the beam sheet wait for it.
  "T1-L02-slab": { status: "in_progress", due: -4, waiting: 9, priority: "critical", corrections: 0, delayReason: "Waiting for lift shaft opening sizes" },
  "T1-L02-col": { status: "resubmitted", due: 1, waiting: 1, priority: "high", corrections: 1 },
  "T1-L02-light": { status: "assigned", due: 3, waiting: 5, priority: "high" },
  "T1-L02-water": { status: "assigned", due: 4, waiting: 5, priority: "normal" },
  "T1-L02-drain": { status: "assigned", due: 4, waiting: 4, priority: "high" },
  "T1-L02-vent": { status: "awaiting_ack", due: 5, waiting: 3, priority: "normal" },
  "T1-L02-beam": { status: "assigned", due: 2, waiting: 6, priority: "high" },
  "T1-L03-slab": { status: "awaiting_review", due: 2, waiting: 3, priority: "high", corrections: 0 },
  "T1-L03-col": { status: "under_review", due: 1, waiting: 2, priority: "normal", corrections: 0 },
  "T1-L03-plan": { status: "issued", shared: true },
  "T1-L04-plan": { status: "in_progress", shared: true, due: 4, waiting: 2 },
  "T2-L02-plan": { status: "awaiting_ack", due: 6, waiting: 2, priority: "high" },
  "T1-L01-slab": { status: "execution", reissued: true, corrections: 1, priority: "high" },
  "T1-L01-water": { status: "execution", reissued: true, corrections: 0 },
  "T1-L01-plan": { status: "execution", reissued: true, shared: true, corrections: 0 },
};

const DONE: Status[] = ["awaiting_issue", "issued", "execution", "completed"];

export function demoItems(): DemoItem[] {
  const raw = skeleton();
  const seq: Record<Discipline, number> = { ARC: 0, STR: 0, MEP: 0 };
  const used = new Set(Object.entries(FIXED).map(([k, n]) => `${raw.find((r) => r.key === k)!.discipline}:${n}`));
  const done = new Map<string, DemoItem>();
  const r = rng("skyline-residences-v1");
  const pick = <T,>(...o: [number, T][]): T => {
    let x = r() * o.reduce((a, [w]) => a + w, 0);
    for (const [w, v] of o) if ((x -= w) < 0) return v;
    return o[0]![1];
  };
  const build = (i: Raw): DemoItem => {
    const script = SCRIPT[i.key] ?? {};
    const blocked = i.dependsOn.some((d) => {
      const u = done.get(d)!;
      return !u.shared && !DONE.includes(u.status);
    });
    const task = i.template === "site_task";
    let status: Status = task
      ? pick([i.stage < 1 ? 6 : 1, "completed"], [3, "in_progress"], [2, "assigned"], [1, "awaiting_ack"], [1, "waiting_info"])
      : blocked
        ? pick([i.stage < 4 ? 4 : 1, "assigned"], [i.stage > 3.5 ? 6 : 1, "draft"], [1, "awaiting_ack"])
        : i.stage < 1
          ? pick([5, "completed"], [6, "execution"], [2, "issued"])
          : i.stage < 2.2
            ? pick([4, "execution"], [5, "issued"], [3, "awaiting_issue"], [1, "resubmitted"], [1, "completed"])
            : i.stage < 3.6
              ? pick([3, "issued"], [2, "awaiting_issue"], [3, "awaiting_review"], [1, "under_review"], [2, "changes_requested"], [1, "resubmitted"], [4, "in_progress"], [1, "waiting_info"])
              : i.stage < 5
                ? pick([4, "in_progress"], [3, "assigned"], [2, "awaiting_ack"], [1, "waiting_info"], [1, "awaiting_review"], [1, "on_hold"])
                : pick([4, "draft"], [3, "assigned"], [2, "awaiting_ack"], [1, "in_progress"]);
    status = script.status ?? status;
    const review = ["awaiting_review", "under_review", "resubmitted"].includes(status);
    const corrections =
      script.corrections ?? (status === "resubmitted" || status === "changes_requested" ? 1 : DONE.includes(status) ? pick([6, 0], [3, 1], [1, 2]) : 0);
    const reissued = script.reissued ?? false;
    const approved = DONE.includes(status) && !task;
    const files = task
      ? -1
      : approved
        ? corrections + (reissued ? 1 : 0)
        : review
          ? corrections
          : status === "changes_requested"
            ? corrections - 1
            : script.shared && status === "in_progress"
              ? 0
              : -1;
    const n = task ? null : (FIXED[i.key] ?? (() => {
      do seq[i.discipline]++;
      while (used.has(`${i.discipline}:${seq[i.discipline]}`));
      return seq[i.discipline];
    })());
    const spread = (from: number, to: number) => Math.round((from + r() * (to - from)) * 10) / 10;
    const waiting =
      script.waiting ??
      (status === "completed" ? spread(6, 42)
        : status === "execution" ? spread(4, 34)
        : status === "issued" ? spread(0.5, 9)
        : status === "awaiting_issue" ? spread(0.3, 3)
        : status === "draft" ? spread(10, 48)
        : review ? pick([5, 1], [3, 2], [2, 4])
        : pick([4, 1], [4, 2], [3, 4], [1, 7]));
    return {
      ...i,
      number: n === null ? null : `SKY-${i.tower}-${i.floor}-${i.discipline}${i.service ? "-" + i.service : ""}-${String(n).padStart(4, "0")}`,
      status,
      corrections,
      reissued,
      shared: script.shared ?? (i.type === "Section" || (i.type === "Floor plan" && DONE.includes(status))),
      priority: script.priority ?? pick([2, "low"], [8, "normal"], [3, "high"], [0.5, "critical"]),
      due: script.due ?? (status === "draft" ? 8 + Math.ceil(r() * 20) : pick([1, -Math.ceil(r() * 4)], [6, Math.ceil(r() * 14)])),
      waiting,
      delayReason: script.delayReason ?? null,
      files,
    };
  };
  for (const i of raw) done.set(i.key, build(i));
  return [...done.values()];
}

export const demoFile = (number: string, rev: number) => `${number}-R${String(rev).padStart(2, "0")}.pdf`;
