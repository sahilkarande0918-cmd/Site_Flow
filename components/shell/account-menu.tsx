"use client";
import { Bell, Check, LogOut, RotateCcw } from "lucide-react";
import { AnimatePresence, domAnimation, LazyMotion } from "motion/react";
import * as m from "motion/react-m";
import Link from "next/link";
import { DropdownMenu as M } from "radix-ui";
import { useState } from "react";
import { toast } from "sonner";
import { Actions, Dialog } from "@/components/dialog";
import { Avatar } from "@/components/ui";
import { api, reloadTo } from "@/lib/client";
import { type Role, ROLE_LABEL } from "@/lib/domain";
import { type DemoPeople, type Me, MENU_ITEM, MenuPanel } from "./shell";

/** A full page load follows every switch, so nothing fetched for the previous person stays in memory. */
export function AccountMenu({ me, demo }: { me: Me; demo: DemoPeople }) {
  const [to, setTo] = useState<{ name: string; role: Role } | null>(null);
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  async function change(p: { name: string; role: Role }) {
    setTo(p);
    try {
      await api("/api/session", { body: { role: p.role } });
      reloadTo("/overview");
    } catch (e) {
      setTo(null);
      toast.error(e instanceof Error ? e.message : "Could not switch.");
    }
  }
  async function leave() {
    await api("/api/session", { method: "DELETE" }).catch(() => {});
    reloadTo("/");
  }
  async function startOver() {
    setBusy(true);
    try {
      await api("/api/demo/reset", { method: "POST" });
      reloadTo("/overview");
    } catch (e) {
      setBusy(false);
      toast.error(e instanceof Error ? e.message : "Could not reset.");
    }
  }
  return (
    <>
      <M.Root>
        <M.Trigger aria-label={`${me.name}, ${ROLE_LABEL[me.role]}. Account menu`} className="flex items-center gap-2.5 rounded-full transition-colors hover:bg-fill xl:bg-[#eceae6] xl:pr-4 xl:hover:bg-[#e0ded8]">
          <Avatar name={me.name} size={40} />
          <span className="hidden text-left leading-tight xl:block">
            <span className="block text-[13px] font-semibold">{me.name}</span>
            <span className="block text-[11px] text-muted">{ROLE_LABEL[me.role]}</span>
          </span>
        </M.Trigger>
        <MenuPanel className="w-[min(330px,calc(100vw-24px))]">
          {demo && (
            <>
              <M.Label className="px-3 pt-2 pb-1.5 text-xs text-muted">Switch person</M.Label>
              {demo.map((p) => (
                <M.Item key={p.role} onSelect={() => p.role !== me.role && change(p)} className={MENU_ITEM}>
                  <Avatar name={p.name} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{p.name}</span>
                    <span className="block text-xs text-muted">{ROLE_LABEL[p.role]}</span>
                  </span>
                  {p.role === me.role && <Check className="!text-ink" />}
                </M.Item>
              ))}
              <M.Separator className="my-1.5 h-px bg-line" />
            </>
          )}
          <M.Item asChild className={MENU_ITEM}>
            <Link href="/notifications?tab=settings">
              <Bell /> Notification settings
            </Link>
          </M.Item>
          {demo && (
            <M.Item onSelect={() => setReset(true)} className={MENU_ITEM}>
              <RotateCcw /> Start the demo again
            </M.Item>
          )}
          <M.Item onSelect={leave} className={MENU_ITEM}>
            <LogOut /> Log out
          </M.Item>
        </MenuPanel>
      </M.Root>
      <Dialog open={reset} onOpenChange={setReset} title="Start the demo again?" note="Your copy of the sample project is replaced with a fresh one. Everything you changed in it is deleted. Other visitors are not affected.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void startOver();
          }}
        >
          <Actions busy={busy} label="Start again" onCancel={() => setReset(false)} tone="danger" />
        </form>
      </Dialog>
      <LazyMotion features={domAnimation}>
        <AnimatePresence>
          {to && (
            <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-workspace" role="status">
              <m.div initial={{ scale: 0.86, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", duration: 0.5, bounce: 0.2 }}>
                <Avatar name={to.name} size={84} />
              </m.div>
              <p className="text-center">
                <span className="block text-lg font-semibold">{to.name}</span>
                <span className="text-muted">{ROLE_LABEL[to.role]}</span>
              </p>
            </m.div>
          )}
        </AnimatePresence>
      </LazyMotion>
    </>
  );
}
