"use client";
import { useRouter } from "next/navigation";
import { LinkButton } from "@/components/ui";

export function GraphFilters({ towers, floors, tower, floor, focus }: { towers: string[]; floors: string[]; tower: string; floor: string; focus: boolean }) {
  const router = useRouter();
  const go = (t: string, f: string) => router.push(`/workflow?tab=graph&tower=${encodeURIComponent(t)}&floor=${encodeURIComponent(f)}`, { scroll: false });
  if (focus)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p>Everything before and after one drawing</p>
        <LinkButton href="/workflow?tab=graph" size="sm" variant="secondary">
          Choose a floor instead
        </LinkButton>
      </div>
    );
  return (
    <div className="flex gap-3">
      <label className="grid text-[13px] font-medium">
        Tower
        <select className="field mt-1 !w-28" value={tower} onChange={(e) => go(e.target.value, floor)}>
          {towers.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label className="grid text-[13px] font-medium">
        Floor
        <select className="field mt-1 !w-28" value={floor} onChange={(e) => go(tower, e.target.value)}>
          {floors.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
