"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { cn } from "@/lib/cn";
import { DISCIPLINE_LABEL, DISCIPLINES } from "@/lib/domain";

export function ReportFilters({ type, period, filterable, towers, params, from, to, today }: { type: string; period: boolean; filterable: boolean; towers: string[]; params: Record<string, string | undefined>; from: string; to: string; today: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const set = (c: Record<string, string>) => {
    const p = new URLSearchParams({ type });
    for (const [k, v] of Object.entries({ ...params, ...c })) if (v) p.set(k, v);
    start(() => router.push(`/reports?${p}`, { scroll: false }));
  };
  const label = "grid text-[13px] font-medium";
  return (
    <div className={cn("mt-5 flex flex-wrap gap-4 transition-opacity", busy && "opacity-60")}>
      {period && (
        <>
          <label className={label}>
            From
            <input type="date" className="field mt-1" max={to} defaultValue={from} key={`f${from}`} onChange={(e) => e.target.value && set({ from: e.target.value, to })} />
          </label>
          <label className={label}>
            To
            <input type="date" className="field mt-1" max={today} defaultValue={to} key={`t${to}`} onChange={(e) => e.target.value && set({ from, to: e.target.value })} />
          </label>
        </>
      )}
      {filterable && (
        <>
          <label className={label}>
            Discipline
            <select className="field mt-1 !w-44" value={params.discipline ?? ""} onChange={(e) => set({ discipline: e.target.value })}>
              <option value="">All</option>
              {DISCIPLINES.map((d) => (
                <option key={d} value={d}>
                  {DISCIPLINE_LABEL[d]}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Tower
            <select className="field mt-1 !w-32" value={params.tower ?? ""} onChange={(e) => set({ tower: e.target.value })}>
              <option value="">All</option>
              {towers.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}
