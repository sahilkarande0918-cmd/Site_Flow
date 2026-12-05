"use client";
import { X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { IconButton } from "./ui";

export type Picked = { id: string; label: string; title: string };
/** Search box that returns drawings the person may see. */
export function ItemPicker({ value, onChange, filter = "", placeholder = "Search by number or title", exclude = [], id }: { value: Picked | null; onChange: (p: Picked | null) => void; filter?: "" | "released" | "issuable"; placeholder?: string; exclude?: string[]; id?: string }) {
  const listId = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Picked[]>([]);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!open) return;
    const c = new AbortController();
    const t = setTimeout(() => {
      api<Picked[]>(`/api/items?q=${encodeURIComponent(q)}${filter ? `&${filter}=1` : ""}`, { signal: c.signal }).then(
        (r) => {
          setRows(r);
          setAt(0);
        },
        () => {},
      );
    }, 150);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [q, open, filter]);
  const list = rows.filter((r) => !exclude.includes(r.id));
  const pick = (r: Picked) => {
    onChange(r);
    setOpen(false);
    setQ("");
  };
  if (value)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-card py-1.5 pr-1.5 pl-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{value.label}</span>
          <span className="block truncate text-xs text-muted">{value.title}</span>
        </span>
        <IconButton label="Choose another" className="size-8 bg-transparent" onClick={() => onChange(null)}>
          <X className="!size-4" />
        </IconButton>
      </div>
    );
  return (
    <div className="relative">
      <input
        id={id}
        className="field"
        value={q}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setAt(Math.max(0, Math.min(at + (e.key === "ArrowDown" ? 1 : -1), list.length - 1)));
          }
          if (e.key === "Enter" && open) {
            e.preventDefault();
            if (list[at]) pick(list[at]);
          }
        }}
      />
      {open && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-2xl border border-line bg-card p-1 shadow-[0_14px_44px_-16px_rgb(17_17_17/0.28)]">
          {list.map((r, i) => (
            <li key={r.id} role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)} onMouseMove={() => setAt(i)} className={cn("cursor-pointer rounded-xl px-3 py-2", i === at && "bg-fill")}>
              <span className="block truncate text-sm font-medium">{r.label}</span>
              <span className="block truncate text-xs text-muted">{r.title}</span>
            </li>
          ))}
          {!list.length && <li className="px-3 py-3 text-[13px] text-muted">No match.</li>}
        </ul>
      )}
    </div>
  );
}
