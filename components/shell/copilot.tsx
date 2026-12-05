"use client";
import { ArrowUp, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { Dialog as D } from "radix-ui";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Badge, IconButton } from "@/components/ui";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import type { Role } from "@/lib/domain";
import type { Answer } from "@/server/ai/assistant";

type Turn = { role: "user"; content: string } | ({ role: "assistant"; content: string } & Pick<Answer, "sources" | "mode" | "note">);
const ASK: Record<Role, string[]> = {
  pm: ["What should I resolve first?", "Who has not acknowledged receipt?", "What has changed since last week?", "What is blocking the second-floor electrical work?"],
  architect: ["Which drawings need my attention today?", "Which drawings are waiting for review?", "Show all open site queries"],
  structural: ["Which drawings need my attention today?", "Which structural drawings are overdue?", "Show open site queries"],
  mep: ["What is blocking the second-floor electrical work?", "Which drawings need my attention today?", "Which plumbing drawings are overdue?"],
  contractor: ["Which drawings need my attention today?", "Show my open site queries", "What was issued in the last 7 days?"],
};

/** Text only: drawing numbers become links, everything else is shown exactly as written. */
export function Linked({ text, sources }: { text: string; sources: { label: string; link: string }[] }): ReactNode {
  const labels = sources.filter((s) => /\d/.test(s.label)).sort((a, b) => b.label.length - a.label.length);
  if (!labels.length) return text;
  const re = new RegExp(`(${labels.map((l) => l.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(re).map((p, i) => {
    const s = labels.find((l) => l.label === p);
    return s ? (
      <Link key={i} href={s.link} className="font-medium underline decoration-sand decoration-2 underline-offset-2 hover:decoration-ink">
        {p}
      </Link>
    ) : (
      <Fragment key={i}>{p}</Fragment>
    );
  });
}

export function Copilot({ open, onOpenChange, ready, role }: { open: boolean; onOpenChange: (o: boolean) => void; ready: boolean; role: Role }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void end.current?.scrollIntoView({ block: "end" }); // returns a promise in newer browsers, which an effect must not return
  }, [turns, busy]);
  async function ask(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const next: Turn[] = [...turns, { role: "user", content }];
    setTurns(next);
    setQ("");
    setBusy(true);
    try {
      const a = await api<Answer>("/api/ai/copilot", { body: { messages: next.slice(-9).map((t) => ({ role: t.role, content: t.content.slice(0, 4000) })) } });
      setTurns([...next, { role: "assistant", content: a.text, sources: a.sources, mode: a.mode, note: a.note }]);
    } catch (e) {
      setTurns([...next, { role: "assistant", content: e instanceof Error ? e.message : "Something went wrong.", sources: [], mode: "rules" }]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 animate-fade bg-ink/25" />
        <D.Content aria-describedby={undefined} className="fixed inset-y-0 right-0 z-50 flex w-full animate-fade flex-col bg-workspace outline-none sm:inset-y-3 sm:right-3 sm:w-[440px] sm:rounded-panel">
          <div className="flex items-center justify-between px-6 pt-5 pb-3">
            <div>
              <D.Title className="flex items-center gap-2 text-lg font-semibold">
                <Sparkles className="size-[18px]" /> Ask SiteFlow
              </D.Title>
              <p className="text-xs text-muted">{ready ? "AI answers from your project data, with links to check" : "AI is not connected. Answers come directly from project data"}</p>
            </div>
            <D.Close asChild>
              <IconButton label="Close">
                <X />
              </IconButton>
            </D.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-3" aria-live="polite">
            {!turns.length && (
              <div className="grid gap-2">
                <p className="mb-2 text-muted">Ask about anything you can see in this project. It reads, it never changes anything.</p>
                {ASK[role].map((x) => (
                  <button key={x} type="button" onClick={() => ask(x)} className="rounded-2xl bg-card px-4 py-3 text-left transition-colors hover:bg-sand-soft">
                    {x}
                  </button>
                ))}
              </div>
            )}
            <div className="grid gap-4">
              {turns.map((t, i) =>
                t.role === "user" ? (
                  <p key={i} className="max-w-[85%] justify-self-end rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-white">
                    {t.content}
                  </p>
                ) : (
                  <div key={i} className="rounded-2xl rounded-bl-md bg-card px-4 py-3">
                    <div className="space-y-1.5 text-[14px] leading-relaxed">
                      {t.content.split("\n").filter(Boolean).map((l, n) => (
                        <p key={n} className={cn(l.startsWith("- ") && "relative pl-4 before:absolute before:top-[0.65em] before:left-0.5 before:size-1 before:rounded-full before:bg-sand")}>
                          <Linked text={l.replace(/^- /, "")} sources={t.sources} />
                        </p>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2.5 text-xs text-muted">
                      <Badge tone={t.mode === "ai" ? "pending" : "neutral"}>{t.mode === "ai" ? "AI generated, check before acting" : "From project data"}</Badge>
                      {t.sources.filter((s) => !/\d/.test(s.label)).map((s) => (
                        <Link key={s.link} href={s.link} className="underline hover:text-ink">
                          {s.label}
                        </Link>
                      ))}
                      {t.note && <span className="basis-full">{t.note}</span>}
                    </div>
                  </div>
                ),
              )}
              {busy && (
                <p className="animate-pulse text-muted" role="status">
                  Looking through the project
                </p>
              )}
              <div ref={end} />
            </div>
          </div>
          <form
            className="flex items-end gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(q);
            }}
          >
            <textarea
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(q);
                }
              }}
              rows={1}
              maxLength={2000}
              aria-label="Your question"
              placeholder="Ask about drawings, people or deadlines"
              className="field !min-h-11 resize-none rounded-3xl !px-4"
            />
            <IconButton label="Send" type="submit" disabled={busy || !q.trim()} className="size-11 bg-ink text-white hover:bg-ink-hover disabled:opacity-40">
              <ArrowUp />
            </IconButton>
          </form>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
