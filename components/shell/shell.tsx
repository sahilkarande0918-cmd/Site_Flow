"use client";
import { Building2, CalendarDays, ChevronDown, ClipboardCheck, EllipsisVertical, FileStack, Gauge, GitBranch, LayoutGrid, type LucideIcon, MessageCircleQuestion, Send, Settings, Sparkles, TrendingUp, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DropdownMenu as M } from "radix-ui";
import { type ReactNode, useState } from "react";
import { Mark } from "@/components/logo";
import { IconButton } from "@/components/ui";
import { api, reloadTo } from "@/lib/client";
import { cn } from "@/lib/cn";
import type { Role } from "@/lib/domain";
import { AccountMenu } from "./account-menu";
import { Copilot } from "./copilot";
import { NotificationBell } from "./notification-bell";
import { SearchButton } from "./search";

type Item = { href: string; label: string; icon: LucideIcon };
const I = {
  overview: { href: "/overview", label: "Overview", icon: LayoutGrid },
  drawings: { href: "/drawings", label: "Drawings", icon: FileStack },
  workflow: { href: "/workflow", label: "Workflow", icon: GitBranch },
  reviews: { href: "/reviews", label: "Reviews", icon: ClipboardCheck },
  transmittals: { href: "/transmittals", label: "Transmittals", icon: Send },
  queries: { href: "/queries", label: "Site queries", icon: MessageCircleQuestion },
  meetings: { href: "/meetings", label: "Meetings", icon: CalendarDays },
  reports: { href: "/reports", label: "Reports", icon: Gauge },
  impact: { href: "/impact", label: "Business impact", icon: TrendingUp },
  automation: { href: "/automation", label: "Automation", icon: Zap },
  settings: { href: "/settings", label: "Settings", icon: Settings },
} satisfies Record<string, Item>;
const DESIGN: [Item[], Item[]] = [
  [I.overview, I.drawings, I.workflow, I.reviews],
  [I.transmittals, I.queries, I.meetings, I.reports],
];
const NAV: Record<Role, [main: Item[], more: Item[]]> = {
  pm: [DESIGN[0], [...DESIGN[1], I.impact, I.automation, I.settings]],
  architect: [DESIGN[0], [...DESIGN[1], I.impact]],
  structural: DESIGN,
  mep: DESIGN,
  contractor: [[I.overview, I.drawings, I.transmittals, I.queries], [I.meetings, I.reports]],
};

export type Me = { id: string; name: string; role: Role; email: string };
export type DemoPeople = { name: string; role: Role }[] | null;
export function Shell({ me, project, projects, logo, demo, aiReady, children }: { me: Me; project: { id: string; name: string }; projects: { id: string; name: string; location: string }[]; logo: string | null; demo: DemoPeople; aiReady: boolean; children: ReactNode }) {
  const path = usePathname();
  const [main, more] = NAV[me.role];
  const on = (h: string) => path === h || path.startsWith(h + "/");
  const moreOn = more.find((m) => on(m.href));
  const [chat, setChat] = useState(false);
  return (
    <div className="mx-auto min-h-dvh max-w-[1560px] sm:p-3 lg:p-5">
      <a href="#content" className="sr-only z-50 rounded-full bg-ink px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <div className="min-h-dvh bg-workspace sm:min-h-[calc(100dvh-24px)] sm:rounded-panel lg:min-h-[calc(100dvh-40px)]">
        <header className="sticky top-0 z-30 flex h-[68px] items-center gap-3 rounded-t-panel bg-workspace/95 px-4 backdrop-blur-sm sm:px-7 lg:grid lg:h-[84px] lg:grid-cols-[1fr_auto_1fr] lg:px-9">
          <Link href="/overview" aria-label="SiteFlow overview" className="flex min-w-0 items-center gap-2.5">
            <Mark className="h-6 lg:h-7" />
            <span className="text-[19px] font-bold tracking-tight max-[400px]:sr-only">SiteFlow</span>
            {/* eslint-disable-next-line @next/next/no-img-element -- a small data URL chosen by the customer */}
            {logo && <img src={logo} alt="" className="ml-2 hidden h-7 max-w-28 border-l border-line pl-4 object-contain xl:block" />}
          </Link>
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {main.map((m) => (
              <NavPill key={m.href} {...m} on={on(m.href)} />
            ))}
            <M.Root>
              <M.Trigger className={cn("inline-flex h-11 items-center gap-1.5 rounded-full px-5 text-sm font-medium transition-colors", moreOn ? "bg-ink text-white" : "text-muted hover:bg-fill hover:text-ink data-[state=open]:bg-fill")}>
                {moreOn?.label ?? "More"} <ChevronDown className="size-4" />
              </M.Trigger>
              <MenuPanel align="center">
                {more.map((m) => (
                  <MenuLink key={m.href} {...m} on={on(m.href)} />
                ))}
              </MenuPanel>
            </M.Root>
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2 lg:ml-0 lg:justify-self-end">
            <ProjectMenu project={project} projects={projects} />
            <SearchButton userId={me.id} />
            <NotificationBell />
            <IconButton label="Ask SiteFlow" onClick={() => setChat(true)} className="max-sm:hidden">
              <Sparkles />
            </IconButton>
            <AccountMenu me={me} demo={demo} />
          </div>
        </header>
        <main id="content" className="px-4 pt-3 pb-28 sm:px-7 lg:px-9 lg:pb-10">
          {children}
        </main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Main">
        {main.map((m) => (
          <Link key={m.href} href={m.href} aria-current={on(m.href) ? "page" : undefined} className={cn("flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium", on(m.href) ? "text-ink" : "text-muted")}>
            <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", on(m.href) && "bg-ink text-white")}>
              <m.icon className="size-[18px]" />
            </span>
            <span className="max-w-full truncate px-0.5">{m.label}</span>
          </Link>
        ))}
        <M.Root>
          <M.Trigger className={cn("flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium", moreOn ? "text-ink" : "text-muted")}>
            <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", moreOn && "bg-ink text-white")}>
              <EllipsisVertical className="size-[18px]" />
            </span>
            More
          </M.Trigger>
          <MenuPanel align="end">
            <M.Item onSelect={() => setChat(true)} className={MENU_ITEM}>
              <Sparkles /> Ask SiteFlow
            </M.Item>
            {more.map((m) => (
              <MenuLink key={m.href} {...m} on={on(m.href)} />
            ))}
          </MenuPanel>
        </M.Root>
      </nav>
      <Copilot open={chat} onOpenChange={setChat} ready={aiReady} role={me.role} />
    </div>
  );
}

function NavPill({ href, label, on }: Item & { on: boolean }) {
  return (
    <Link href={href} aria-current={on ? "page" : undefined} className={cn("inline-flex h-11 items-center rounded-full text-sm font-medium transition-colors", on ? "bg-ink px-7 text-white" : "px-5 text-muted hover:bg-fill hover:text-ink")}>
      {label}
    </Link>
  );
}
export const MENU_ITEM = "flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm outline-none select-none data-[highlighted]:bg-fill [&_svg]:size-[17px] [&_svg]:shrink-0 [&_svg]:text-muted";
export function MenuPanel({ children, align = "end", className }: { children: ReactNode; align?: "end" | "center" | "start"; className?: string }) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={8} collisionPadding={12} className={cn("z-40 max-h-[min(76dvh,600px)] min-w-56 animate-fade overflow-y-auto rounded-2xl border border-line bg-card p-1.5 shadow-[0_14px_44px_-16px_rgb(17_17_17/0.28)]", className)}>
        {children}
      </M.Content>
    </M.Portal>
  );
}
function MenuLink({ href, label, icon: Icon, on }: Item & { on: boolean }) {
  return (
    <M.Item asChild className={cn(MENU_ITEM, on && "font-semibold")}>
      <Link href={href}>
        <Icon /> {label}
      </Link>
    </M.Item>
  );
}

function ProjectMenu({ project, projects }: { project: { id: string; name: string }; projects: { id: string; name: string; location: string }[] }) {
  if (projects.length < 2) return null;
  const go = async (id: string) => {
    if (id === project.id) return;
    await api("/api/session", { method: "PATCH", body: { projectId: id } });
    reloadTo("/overview");
  };
  return (
    <M.Root>
      <M.Trigger aria-label={`Project: ${project.name}. Change project`} className="inline-flex h-10 items-center gap-2 rounded-full bg-[#eceae6] px-3 text-[13px] font-medium transition-colors hover:bg-[#e0ded8] 2xl:px-4">
        <Building2 className="size-[18px] 2xl:size-4" />
        <span className="hidden max-w-40 truncate 2xl:block">{project.name}</span>
        <ChevronDown className="hidden size-3.5 2xl:block" />
      </M.Trigger>
      <MenuPanel>
        <M.Label className="px-3 pt-2 pb-1 text-xs text-muted">Projects</M.Label>
        {projects.map((p) => (
          <M.Item key={p.id} onSelect={() => go(p.id)} className={cn(MENU_ITEM, p.id === project.id && "bg-fill")}>
            <span>
              <span className="block font-medium">{p.name}</span>
              <span className="block text-xs text-muted">{p.location}</span>
            </span>
          </M.Item>
        ))}
      </MenuPanel>
    </M.Root>
  );
}
