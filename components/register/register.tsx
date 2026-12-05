"use client";
import { type ColumnDef, createColumnHelper, flexRender, rowSelectionFeature, type RowSelectionState, columnVisibilityFeature, tableFeatures, useTable } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, Bookmark, CalendarClock, Columns3, Download, FileSpreadsheet, Filter, Plus, Search, Send, Trash2, Upload, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu as M } from "radix-ui";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Actions, Dialog } from "@/components/dialog";
import { MENU_ITEM, MenuPanel } from "@/components/shell/shell";
import { Avatar, Badge, Button, buttonClass, Card, Empty, Field, IconButton, LinkButton, PageHead, Pager, StatusBadge } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { cn } from "@/lib/cn";
import { DISCIPLINE_LABEL, DISCIPLINES, PRIORITIES, PRIORITY_LABEL, type Role, revLabel, SERVICES, STATUS_LABEL, STATUSES } from "@/lib/domain";
import { dueText, fmtDate, since } from "@/lib/time";
import type { Facets, ItemRow, RegisterQuery } from "@/server/register";
import { NewItemDialog } from "./new-item";

type Props = {
  rows: ItemRow[];
  total: number;
  query: RegisterQuery;
  params: Record<string, string>;
  facets: Facets;
  views: { id: string; name: string; query: string }[];
  role: Role;
  today: string;
  openNew: boolean;
};
const FLAGS = [
  ["", "All"],
  ["overdue", "Overdue"],
  ["blocked", "Blocked"],
  ["unacknowledged", "Not acknowledged"],
  ["review", "In review"],
  ["corrections", "To correct"],
] as const;
const features = tableFeatures({ rowSelectionFeature, columnVisibilityFeature });
const helper = createColumnHelper<typeof features, ItemRow>();

export function Register({ rows, total, query, params, facets, views, role, today, openNew }: Props) {
  const router = useRouter();
  const path = usePathname();
  const [loading, start] = useTransition();
  const site = role === "contractor";
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [filters, setFilters] = useState(false);

  // Column choice is a personal habit, so it is remembered on this device.
  useEffect(() => {
    const saved = localStorage.getItem("sf-columns");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration, the server cannot know it
    if (saved) setHidden(JSON.parse(saved) as Record<string, boolean>);
  }, []);

  const href = (change: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) if (v) p.set(k, v);
      else p.delete(k);
    if (!("page" in change)) p.delete("page");
    return `${path}${p.size ? `?${p}` : ""}`;
  };
  const go = (change: Record<string, string | undefined>) => {
    setSelection({});
    start(() => router.push(href(change), { scroll: false }));
  };
  const sortHref = (key: RegisterQuery["sort"]) => href({ sort: key, dir: query.sort === key && (query.dir ?? "asc") === "asc" ? "desc" : undefined });

  const columns = useMemo(() => {
    const all = helper.columns([
      helper.display({ id: "drawing", header: "Drawing", enableHiding: false, cell: ({ row: { original: r } }) => <DrawingCell r={r} /> }),
      helper.accessor("discipline", { id: "discipline", header: "Discipline", cell: ({ row: { original: r } }) => (r.service ? SERVICES[r.service as keyof typeof SERVICES] : DISCIPLINE_LABEL[r.discipline]) }),
      helper.display({ id: "place", header: "Tower, floor", cell: ({ row: { original: r } }) => [r.tower, r.floor].filter(Boolean).join(", ") }),
      helper.display({ id: "rev", header: "Rev", cell: ({ row: { original: r } }) => (r.latestRevision === null ? "" : revLabel(r.latestRevision)) }),
      helper.display({ id: "status", header: "Status", cell: ({ row: { original: r } }) => <Flags r={r} /> }),
      helper.display({ id: "owner", header: "With", cell: ({ row: { original: r } }) => r.owner && <span className="flex items-center gap-2 whitespace-nowrap"><Avatar name={r.owner} size={24} /> {r.owner}</span> }),
      helper.display({ id: "waiting", header: "For", cell: ({ row: { original: r } }) => <span className="whitespace-nowrap">{r.owner ? since(r.ownerSince) : ""}</span> }),
      helper.display({ id: "due", header: "Deadline", cell: ({ row: { original: r } }) => <Due r={r} today={today} /> }),
      helper.display({ id: "next", header: "Next action", cell: ({ row: { original: r } }) => <span className="line-clamp-2 min-w-32">{r.next}</span> }),
      helper.accessor("priority", { id: "priority", header: "Priority", cell: ({ getValue }) => PRIORITY_LABEL[getValue()] }),
      helper.accessor("package", { id: "package", header: "Work package", cell: ({ getValue }) => getValue() ?? "" }),
      helper.accessor("progress", { id: "progress", header: "Progress", cell: ({ getValue }) => `${getValue()}%` }),
    ]) as ColumnDef<typeof features, ItemRow>[];
    const drop = site ? ["owner", "waiting", "due", "priority", "package"] : ["progress"];
    return all.filter((c) => !drop.includes(c.id!));
  }, [site, today]);
  const table = useTable({
    features,
    data: rows,
    columns,
    getRowId: (r) => r.id,
    state: { rowSelection: selection, columnVisibility: { priority: false, package: false, ...hidden } },
    onRowSelectionChange: setSelection,
    onColumnVisibilityChange: (u) => {
      const next = typeof u === "function" ? u({ priority: false, package: false, ...hidden }) : u;
      setHidden(next);
      localStorage.setItem("sf-columns", JSON.stringify(next));
    },
    enableRowSelection: role === "pm",
  });
  const chosen = Object.keys(selection).filter((k) => selection[k]);
  const SORT: Partial<Record<string, RegisterQuery["sort"]>> = site ? { drawing: "number" } : { drawing: "number", status: "status", waiting: "waiting", due: "due", priority: "priority" };
  const extra = [query.discipline.length, query.service, query.status.length, query.priority.length, query.owner, query.tower, query.floor, query.pkg].filter(Boolean).length;
  const exportHref = (format: string) => `/api/reports/register?${new URLSearchParams({ ...params, format })}`;

  return (
    <>
      <PageHead title={site ? "Drawings issued to you" : "Drawing register"} note={site ? "Only approved drawings appear here. Always build from the revision marked current." : undefined}>
        {role === "pm" && <NewItemDialog facets={facets} initial={openNew} />}
        {role === "pm" && (
          <LinkButton href="/drawings/import" variant="secondary">
            <FileSpreadsheet /> Import Excel
          </LinkButton>
        )}
        {!site && (
          <LinkButton href="/drawings/upload" variant="secondary">
            <Upload /> Upload files
          </LinkButton>
        )}
        <M.Root>
          <M.Trigger className={buttonClass({ variant: "secondary" })}>
            <Download /> Export
          </M.Trigger>
          <MenuPanel>
            {[["xlsx", "Excel"], ["pdf", "PDF"], ["csv", "CSV"]].map(([f, l]) => (
              <M.Item key={f} asChild className={MENU_ITEM}>
                <a href={exportHref(f!)}>{l}</a>
              </M.Item>
            ))}
          </MenuPanel>
        </M.Root>
      </PageHead>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox value={query.q ?? ""} onSearch={(q) => go({ q })} />
        {!site && (
          <div className="no-bar order-last -mx-1 flex max-w-full gap-1 overflow-x-auto px-1 py-0.5 xl:order-none">
            {FLAGS.map(([k, l]) => (
              <button key={k} type="button" aria-pressed={(query.flag ?? "") === k} onClick={() => go({ flag: k })} className={cn("h-9 rounded-full px-4 text-[13px] font-medium whitespace-nowrap transition-colors", (query.flag ?? "") === k ? "bg-ink text-white" : "text-muted hover:bg-fill hover:text-ink")}>
                {l}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant="secondary" size="sm" aria-expanded={filters} onClick={() => setFilters(!filters)}>
            <Filter /> Filters{extra > 0 && <span className="tabular rounded-full bg-sand px-1.5 text-xs text-ink">{extra}</span>}
          </Button>
          {!site && <Views views={views} params={params} onOpen={(q) => start(() => router.push(`${path}?${q}`))} />}
          <M.Root>
            <M.Trigger asChild>
              <IconButton label="Choose columns" className="size-8 max-md:hidden">
                <Columns3 className="!size-4" />
              </IconButton>
            </M.Trigger>
            <MenuPanel>
              {table.getAllLeafColumns().filter((c) => c.id !== "drawing").map((c) => (
                <M.CheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()} className={MENU_ITEM}>
                  <input type="checkbox" readOnly tabIndex={-1} checked={c.getIsVisible()} className="size-4 accent-ink" /> {String(c.columnDef.header)}
                </M.CheckboxItem>
              ))}
            </MenuPanel>
          </M.Root>
        </div>
      </div>

      {filters && <Filters query={query} facets={facets} site={site} onChange={go} />}

      {chosen.length > 0 && <BulkBar ids={chosen} facets={facets} today={today} rows={rows} clear={() => setSelection({})} />}

      <Card className={cn("p-0 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
        {rows.length === 0 ? (
          <Empty title={params.q || extra || query.flag ? "No drawing matches" : site ? "No drawing has been issued to you yet" : "No drawing yet"} action={(params.q || extra || query.flag) && <Button variant="secondary" onClick={() => start(() => router.push(path))}>Clear search and filters</Button>}>
            {params.q || extra || query.flag ? "Try fewer filters or another number." : site ? "You will be notified when the Project Manager issues one." : "Create the first work item or import your Excel register."}
          </Empty>
        ) : (
          <>
            <div className="scroll-x hidden md:block">
              <table className="w-full text-[13.5px]">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    {role === "pm" && (
                      <th className="w-11 pl-5">
                        <input type="checkbox" aria-label="Select all on this page" checked={table.getIsAllRowsSelected()} onChange={table.getToggleAllRowsSelectedHandler()} className="size-4 align-middle accent-ink" />
                      </th>
                    )}
                    {table.getHeaderGroups()[0]!.headers.map((h, i) => {
                      const key = SORT[h.column.id];
                      const on = key === query.sort;
                      return (
                        <th key={h.id} aria-sort={on ? (query.dir === "desc" ? "descending" : "ascending") : undefined} className={cn("py-3.5 pr-4 font-medium whitespace-nowrap", i === 0 && role !== "pm" && "pl-5")}>
                          {key ? (
                            <Link href={sortHref(key)} scroll={false} className={cn("inline-flex items-center gap-1 hover:text-ink", on && "font-semibold text-ink")}>
                              {flexRender(h.column.columnDef.header, h.getContext())}
                              {on && (query.dir === "desc" ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                            </Link>
                          ) : (
                            flexRender(h.column.columnDef.header, h.getContext())
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((r) => (
                    <tr key={r.id} className={cn("border-t border-line transition-colors hover:bg-workspace", r.getIsSelected() && "bg-sand-soft/50 hover:bg-sand-soft/60")}>
                      {role === "pm" && (
                        <td className="pl-5">
                          <input type="checkbox" aria-label={`Select ${r.original.label}`} checked={r.getIsSelected()} onChange={r.getToggleSelectedHandler()} className="size-4 align-middle accent-ink" />
                        </td>
                      )}
                      {r.getVisibleCells().map((c, i) => (
                        <td key={c.id} className={cn("py-3 pr-4 align-middle", i === 0 && role !== "pm" && "pl-5")}>
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {rows.map((r) => (
                <li key={r.id} className="flex gap-3 p-4">
                  {role === "pm" && <input type="checkbox" aria-label={`Select ${r.label}`} checked={!!selection[r.id]} onChange={() => table.getRow(r.id).toggleSelected()} className="mt-1 size-[18px] shrink-0 accent-ink" />}
                  <Link href={`/drawings/${r.id}`} className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-3">
                      <span className="font-medium">{r.title}</span>
                      <span className="tabular shrink-0 text-muted">{r.latestRevision === null ? "" : revLabel(r.latestRevision)}</span>
                    </span>
                    <span className="block truncate text-xs text-muted">{r.label}</span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Flags r={r} />
                    </span>
                    <span className="mt-2 flex flex-wrap justify-between gap-x-4 text-[13px]">
                      <span>{r.owner ? `${r.owner}, ${since(r.ownerSince)}` : r.next}</span>
                      <Due r={r} today={today} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      <Pager page={query.page} size={query.size} total={total} href={(p) => href({ page: p > 1 ? String(p) : undefined })} />
    </>
  );
}

function DrawingCell({ r }: { r: ItemRow }) {
  return (
    <Link href={`/drawings/${r.id}`} className="block max-w-[330px] min-w-48 hover:underline">
      <span className="block truncate font-medium">{r.label}</span>
      <span className="block truncate text-[12.5px] text-muted">{r.title}</span>
    </Link>
  );
}
function Flags({ r }: { r: ItemRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      <StatusBadge status={r.status} />
      {r.executionHold && <Badge tone="overdue">Do not build</Badge>}
      {r.blocked && <Badge>Blocked</Badge>}
      {r.unacknowledged && <Badge tone="overdue">Not acknowledged</Badge>}
    </span>
  );
}
function Due({ r, today }: { r: ItemRow; today: string }) {
  if (!r.dueDate || r.approvedAt) return null;
  return (
    <span className={cn("whitespace-nowrap", r.overdue && "font-medium text-overdue-ink")} title={fmtDate(r.dueDate)}>
      {dueText(r.dueDate, today)}
    </span>
  );
}

function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string | undefined) => void }) {
  const [q, setQ] = useState(value);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          clearTimeout(t.current);
          t.current = setTimeout(() => onSearch(e.target.value.trim() || undefined), 350);
        }}
        placeholder="Number, title or file name"
        aria-label="Search the register"
        className="field !rounded-full !pl-10"
      />
    </div>
  );
}

function Filters({ query, facets, site, onChange }: { query: RegisterQuery; facets: Facets; site: boolean; onChange: (c: Record<string, string | undefined>) => void }) {
  const pick = (label: string, key: string, value: string, options: [string, string][]): ReactNode => (
    <Field label={label}>
      <select className="field" value={value} onChange={(e) => onChange({ [key]: e.target.value || undefined })}>
        <option value="">All</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Field>
  );
  const statuses = site ? STATUSES.filter((s) => ["issued", "execution", "completed"].includes(s)) : STATUSES;
  return (
    <Card className="mb-3 grid animate-fade grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-8">
      {pick("Discipline", "discipline", query.discipline[0] ?? "", DISCIPLINES.map((d) => [d, DISCIPLINE_LABEL[d]]))}
      {pick("Service", "service", query.service ?? "", Object.entries(SERVICES))}
      {pick("Status", "status", query.status.length === 1 ? query.status[0]! : "", statuses.map((s) => [s, STATUS_LABEL[s]]))}
      {!site && pick("With", "owner", query.owner ?? "", [["me", "Me"], ...facets.people.map((p): [string, string] => [p.id, p.name])])}
      {!site && pick("Priority", "priority", query.priority[0] ?? "", PRIORITIES.map((p) => [p, PRIORITY_LABEL[p]]))}
      {pick("Tower", "tower", query.tower ?? "", facets.towers.map((t) => [t, t]))}
      {pick("Floor", "floor", query.floor ?? "", facets.floors.map((t) => [t, t]))}
      {!site && pick("Work package", "pkg", query.pkg ?? "", facets.packages.map((p) => [p.id, p.name]))}
    </Card>
  );
}

function Views({ views, params, onOpen }: { views: Props["views"]; params: Record<string, string>; onOpen: (q: string) => void }) {
  const { run, busy } = useAction();
  const [naming, setNaming] = useState(false);
  const q = new URLSearchParams(Object.entries(params).filter(([k]) => k !== "page")).toString();
  return (
    <>
      <M.Root>
        <M.Trigger className={buttonClass({ variant: "secondary", size: "sm" })}>
          <Bookmark /> Views
        </M.Trigger>
        <MenuPanel>
          {views.map((v) => (
            <M.Item key={v.id} onSelect={() => onOpen(v.query)} className={cn(MENU_ITEM, "justify-between")}>
              {v.name}
              <button
                type="button"
                aria-label={`Delete view ${v.name}`}
                className="rounded-lg p-1.5 hover:bg-line"
                onClick={(e) => {
                  e.stopPropagation();
                  void run(() => api("/api/views", { method: "DELETE", body: { id: v.id } }), "View deleted");
                }}
              >
                <Trash2 className="!size-4" />
              </button>
            </M.Item>
          ))}
          {!views.length && <p className="px-3 py-2 text-[13px] text-muted">No saved view yet.</p>}
          <M.Separator className="my-1 h-px bg-line" />
          <M.Item onSelect={() => setNaming(true)} disabled={!q} className={cn(MENU_ITEM, "data-[disabled]:opacity-45")}>
            <Plus /> Save these filters
          </M.Item>
        </MenuPanel>
      </M.Root>
      <Dialog open={naming} onOpenChange={setNaming} title="Save this view" note="Keeps the present search, filters and sorting for next time.">
        <form
          onSubmit={async (e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name"));
            if (await run(() => api("/api/views", { body: { name, query: q } }), "View saved")) setNaming(false);
          }}
        >
          <Field label="Name">
            <input name="name" className="field" required maxLength={60} autoFocus placeholder="For example: Tower 1 structural, overdue" />
          </Field>
          <Actions busy={busy} label="Save view" onCancel={() => setNaming(false)} />
        </form>
      </Dialog>
    </>
  );
}

type Op = "assign" | "deadline" | "remind" | "send";
function BulkBar({ ids, facets, today, rows, clear }: { ids: string[]; facets: Facets; today: string; rows: ItemRow[]; clear: () => void }) {
  const { run, busy } = useAction();
  const [op, setOp] = useState<Op | null>(null);
  const drafts = rows.some((r) => ids.includes(r.id) && r.status === "draft");
  const apply = async (body: Record<string, unknown>) => {
    const r = await run(
      () => api<{ done: number; skipped: string[] }>("/api/items/bulk", { body: { ids, op: body } }),
      (x) => `${x.done} updated${x.skipped.length ? `, ${x.skipped.length} skipped. ${x.skipped.slice(0, 2).join(". ")}` : ""}`,
    );
    if (r) {
      setOp(null);
      clear();
    }
  };
  return (
    <div className="sticky top-[76px] z-20 mb-3 flex animate-fade flex-wrap items-center gap-2 rounded-2xl bg-ink p-2 pl-5 text-white lg:top-[92px]">
      <span className="tabular mr-auto font-medium">{ids.length} selected</span>
      {drafts && (
        <Button size="sm" variant="sand" disabled={busy} onClick={() => apply({ type: "send" })}>
          <Send /> Send drafts
        </Button>
      )}
      <Button size="sm" variant="secondary" onClick={() => setOp("assign")}>
        <UserRound /> Assign
      </Button>
      <Button size="sm" variant="secondary" onClick={() => setOp("deadline")}>
        <CalendarClock /> Deadline
      </Button>
      <Button size="sm" variant="secondary" onClick={() => setOp("remind")}>
        <Send /> Remind
      </Button>
      <IconButton label="Clear selection" className="size-8 bg-transparent text-white hover:bg-white/15" onClick={clear}>
        <X />
      </IconButton>
      <Dialog open={!!op} onOpenChange={(o) => !o && setOp(null)} title={{ assign: "Assign to one person", deadline: "Change the deadline", remind: "Send a reminder", send: "" }[op ?? "send"]} note={`${ids.length} selected. Items where this is not possible are skipped and listed.`}>
        <form
          className="text-text"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget));
            void apply({ type: op, ...f });
          }}
        >
          {op === "assign" && (
            <Field label="Responsible person" hint="They are notified and asked to acknowledge.">
              <select name="assigneeId" required className="field" defaultValue="">
                <option value="" disabled>
                  Choose
                </option>
                {facets.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {op === "deadline" && (
            <div className="grid gap-4">
              <Field label="New deadline">
                <input type="date" name="dueDate" required min={today} className="field" />
              </Field>
              <Field label="Reason">
                <input name="reason" className="field" maxLength={500} />
              </Field>
            </div>
          )}
          {op === "remind" && (
            <Field label="Message" hint="Left empty, each person gets the next action and deadline of their own item.">
              <textarea name="message" className="field" maxLength={1000} />
            </Field>
          )}
          <Actions busy={busy} label={op === "remind" ? "Send reminders" : "Apply"} onCancel={() => setOp(null)} />
        </form>
      </Dialog>
    </div>
  );
}
