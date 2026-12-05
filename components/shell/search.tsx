"use client";
import { Clock, CornerDownLeft, Search as SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import type { Hit } from "@/server/search";

export function SearchButton({ userId }: { userId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [at, setAt] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const key = `sf-recent-${userId}`; // per person, so switching accounts does not show someone else's searches

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const c = new AbortController();
    const t = setTimeout(() => {
      setState("busy");
      api<Hit[]>(`/api/search?q=${encodeURIComponent(term)}`, { signal: c.signal }).then(
        (h) => {
          setHits(h);
          setAt(0);
          setState("done");
        },
        (e) => !(e instanceof DOMException) && setState("error"),
      );
    }, 180);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [q]);

  const show = q.trim().length >= 2 ? hits : [];
  const change = (o: boolean) => {
    setOpen(o);
    if (o) setRecent(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
    else {
      setQ("");
      setHits([]);
      setState("idle");
    }
  };
  const go = (h: Hit) => {
    localStorage.setItem(key, JSON.stringify([q.trim(), ...recent.filter((r) => r !== q.trim())].slice(0, 6)));
    change(false);
    router.push(h.link);
  };
  const move = (d: number) => {
    const n = (at + d + show.length) % Math.max(1, show.length);
    setAt(n);
    list.current?.querySelector(`[data-i="${n}"]`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <D.Root open={open} onOpenChange={change}>
      <D.Trigger asChild>
        <IconButton label="Search (Ctrl K)">
          <SearchIcon />
        </IconButton>
      </D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 animate-fade bg-ink/35" />
        <D.Content aria-describedby={undefined} className="fixed top-3 left-1/2 z-50 w-[min(640px,calc(100vw-24px))] -translate-x-1/2 animate-fade overflow-hidden rounded-panel bg-card outline-none sm:top-[12vh]">
          <D.Title className="sr-only">Search</D.Title>
          <div className="flex items-center gap-3 border-b border-line px-5">
            <SearchIcon className="size-5 shrink-0 text-muted" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (!["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) return;
                e.preventDefault();
                if (e.key !== "Enter") move(e.key === "ArrowDown" ? 1 : -1);
                else if (show[at]) go(show[at]);
              }}
              role="combobox"
              aria-expanded={show.length > 0}
              aria-controls="search-results"
              aria-activedescendant={show.length ? `hit-${at}` : undefined}
              placeholder="Drawing number, title, query or file"
              aria-label="Search drawings, files, queries and transmittals"
              className="h-16 w-full bg-transparent text-[17px] outline-none placeholder:text-muted"
            />
          </div>
          <div ref={list} id="search-results" role="listbox" aria-label="Results" className="max-h-[60dvh] overflow-y-auto p-2">
            {show.map((h, i) => (
              <div key={i}>
                {show[i - 1]?.group !== h.group && <p className="px-3 pt-3 pb-1 text-xs text-muted">{h.group}</p>}
                <button type="button" id={`hit-${i}`} data-i={i} role="option" aria-selected={i === at} tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => go(h)} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", i === at && "bg-fill")}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{h.label}</span>
                    <span className="block truncate text-[13px] text-muted">{h.detail}</span>
                  </span>
                  {i === at && <CornerDownLeft className="size-4 shrink-0 text-muted" />}
                </button>
              </div>
            ))}
            {!show.length && q.trim().length >= 2 && (
              <p className="px-3 py-10 text-center text-muted" role="status">
                {state === "done" ? "Nothing found that you can open." : state === "error" ? "Search is not available right now." : "Searching"}
              </p>
            )}
            {q.trim().length < 2 && (
              <div className="p-1">
                {recent.length ? (
                  <>
                    <p className="px-2 pt-1 pb-1 text-xs text-muted">Recent searches</p>
                    {recent.map((r) => (
                      <button key={r} type="button" onClick={() => setQ(r)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-fill">
                        <Clock className="size-4 text-muted" /> {r}
                      </button>
                    ))}
                  </>
                ) : (
                  <p className="px-3 py-8 text-center text-muted">Type at least two characters.</p>
                )}
              </div>
            )}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
