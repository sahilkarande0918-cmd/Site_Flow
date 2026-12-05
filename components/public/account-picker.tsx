"use client";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Avatar, Notice } from "@/components/ui";
import { api, reloadTo } from "@/lib/client";
import { type Role, ROLE_LABEL } from "@/lib/domain";

const DOES: Record<Role, string> = {
  pm: "Tracks all work, follows up, issues drawings",
  architect: "Prepares plans, reviews and approves",
  structural: "Prepares slab, beam and column drawings",
  mep: "Prepares electrical, plumbing and duct drawings",
  contractor: "Builds from issued drawings, raises queries",
};
export function AccountPicker({ people, target }: { people: { name: string; role: Role }[]; target: string }) {
  const [busy, setBusy] = useState<Role | null>(null);
  const [error, setError] = useState("");
  async function enter(role: Role) {
    setBusy(role);
    setError("");
    try {
      await api("/api/session", { body: { role } });
      reloadTo(target);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not log in.");
      setBusy(null);
    }
  }
  return (
    <>
      <ul className="stagger mt-8 grid gap-2.5">
        {people.map((p) => (
          <li key={p.role}>
            <button
              type="button"
              onClick={() => enter(p.role)}
              disabled={!!busy}
              className="group flex w-full items-center gap-4 rounded-card bg-card p-4 text-left transition-[background-color,opacity] hover:bg-ink hover:text-white disabled:opacity-50 aria-busy:opacity-100"
              aria-busy={busy === p.role}
            >
              <Avatar name={p.name} size={46} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{ROLE_LABEL[p.role]}</span>
                <span className="block text-[13px] text-muted transition-colors group-hover:text-white/70">
                  {p.name}. {DOES[p.role]}
                </span>
              </span>
              {busy === p.role ? <LoaderCircle className="size-5 animate-spin" /> : <ArrowRight className="size-5 shrink-0 opacity-40 transition-all group-hover:translate-x-1 group-hover:opacity-100" />}
            </button>
          </li>
        ))}
      </ul>
      <div aria-live="polite" className="mt-4 text-[13px] text-muted">
        {busy && "Preparing your copy of the project"}
      </div>
      {error && <Notice tone="overdue">{error}</Notice>}
    </>
  );
}
