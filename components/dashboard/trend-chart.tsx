"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Trend } from "@/server/dashboard";
import { fmtDate } from "@/lib/time";

const SERIES = [
  { key: "submitted", label: "Submitted", color: "#b9b6ae" },
  { key: "approved", label: "Approved", color: "#111111" },
  { key: "issued", label: "Issued to site", color: "#d0a570" },
] as const;

export default function TrendChart({ data }: { data: Trend }) {
  const rows = data.map((d) => ({ ...d, name: fmtDate(d.week).slice(0, 6) }));
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} /> {s.label}
          </li>
        ))}
      </ul>
      <div className="h-52 overflow-hidden" aria-hidden>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 260, height: 208 }}>
          <BarChart accessibilityLayer={false} data={rows} margin={{ top: 4, right: 0, bottom: 0, left: -22 }} barGap={2} barCategoryGap="26%">
            <CartesianGrid vertical={false} stroke="#efeeea" />
            <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#676663" }} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#676663" }} />
            <Tooltip
              cursor={{ fill: "#f7f6f3" }}
              labelFormatter={(l) => `Week to ${l}`}
              contentStyle={{ borderRadius: 14, border: "1px solid #e5e4df", boxShadow: "none", fontSize: 12.5 }}
              itemStyle={{ color: "#1c1c1c", padding: 0 }}
            />
            {SERIES.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={14} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only">
        <table>
        <caption>Drawings submitted, approved and issued per week</caption>
        <thead>
          <tr>
            <th>Week to</th>
            {SERIES.map((s) => (
              <th key={s.key}>{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.week}>
              <td>{r.name}</td>
              <td>{r.submitted}</td>
              <td>{r.approved}</td>
              <td>{r.issued}</td>
            </tr>
          ))}
        </tbody>
        </table>
      </div>
    </div>
  );
}
