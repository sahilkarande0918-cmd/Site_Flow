import { type LucideIcon, Inbox } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { initials, STATUS_LABEL, STATUS_TONE, type Status, type Tone } from "@/lib/domain";

const BUTTON = {
  base: "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-[background-color,color,border-color,transform] duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4",
  size: { sm: "h-8 px-3.5 text-[13px]", md: "h-10 px-5 text-sm", lg: "h-12 px-7 text-[15px]" },
  variant: {
    primary: "bg-ink text-white hover:bg-ink-hover",
    secondary: "border border-line bg-card text-text hover:border-[#cfcdc6] hover:bg-workspace",
    sand: "bg-sand text-ink hover:bg-[#d3ab7b]",
    ghost: "text-text hover:bg-fill",
    danger: "bg-overdue text-overdue-ink hover:bg-[#eec5c0]",
  },
} as const;
type Look = { variant?: keyof typeof BUTTON.variant; size?: keyof typeof BUTTON.size };
export const buttonClass = ({ variant = "primary", size = "md" }: Look = {}, extra?: string) =>
  cn(BUTTON.base, BUTTON.size[size], BUTTON.variant[variant], extra);
export function Button({ variant, size, className, type = "button", ...p }: ComponentProps<"button"> & Look) {
  return <button type={type} className={buttonClass({ variant, size }, className)} {...p} />;
}
export function LinkButton({ variant, size, className, ...p }: ComponentProps<typeof Link> & Look) {
  return <Link className={buttonClass({ variant, size }, className)} {...p} />;
}
export function IconButton({ label, className, ...p }: ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "relative inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-[#eceae6] text-text transition-colors hover:bg-[#e0ded8] [&_svg]:size-[18px]",
        className,
      )}
      {...p}
    />
  );
}

export function Card({ className, ...p }: ComponentProps<"section">) {
  return <section className={cn("rounded-card bg-card p-5", className)} {...p} />;
}
export function CardHead({ title, note, action, className }: { title: string; note?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-4 flex items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {note && <p className="mt-0.5 text-[13px] text-muted">{note}</p>}
      </div>
      {action}
    </div>
  );
}
export function More({ href, children = "View all" }: { href: string; children?: ReactNode }) {
  return (
    <Link href={href} className="shrink-0 text-[13px] font-medium text-muted underline-offset-4 hover:text-ink hover:underline">
      {children}
    </Link>
  );
}

const TONE: Record<Tone, string> = {
  neutral: "bg-fill text-[#4d4c49]",
  approved: "bg-approved text-approved-ink",
  pending: "bg-pending text-pending-ink",
  overdue: "bg-overdue text-overdue-ink",
  dark: "bg-ink text-white",
};
export function Badge({ tone = "neutral", className, ...p }: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap", TONE[tone], className)}
      {...p}
    />
  );
}
export const StatusBadge = ({ status }: { status: Status }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;

const FACES = ["bg-[#a3805c]", "bg-[#5f5c55]", "bg-[#b08a52]", "bg-[#8b7f70]", "bg-[#7a5a4a]"];
export function Avatar({ name, size = 28, className }: { name: string; size?: number; className?: string }) {
  const n = [...name].reduce((a, c) => (a * 4 + c.charCodeAt(0)) % 9973, 1);
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white", FACES[n % FACES.length], className)}
    >
      {initials(name)}
    </span>
  );
}
export function Person({ name, sub, size = 28 }: { name: string | null; sub?: ReactNode; size?: number }) {
  if (!name) return <span className="text-muted">Nobody</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5">
      <Avatar name={name} size={size} />
      <span className="min-w-0">
        <span className="block truncate">{name}</span>
        {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
      </span>
    </span>
  );
}

export function Empty({ title, children, icon: Icon = Inbox, action }: { title: string; children?: ReactNode; icon?: LucideIcon; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="mb-3 flex size-11 items-center justify-center rounded-full bg-fill text-muted">
        <Icon className="size-5" />
      </span>
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1 max-w-sm text-[13px] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHead({ title, note, crumbs, children }: { title: ReactNode; note?: ReactNode; crumbs?: { label: string; href?: string }[]; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 flex-1 basis-72">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-1.5 flex flex-wrap gap-1.5 text-[13px] text-muted">
            {crumbs.map((c, i) => (
              <span key={c.label} className="flex gap-1.5">
                {i > 0 && <span aria-hidden>/</span>}
                {c.href ? (
                  <Link href={c.href} className="hover:text-ink">
                    {c.label}
                  </Link>
                ) : (
                  c.label
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-[26px] leading-tight font-semibold sm:text-[30px]">{title}</h1>
        {note && <p className="mt-1.5 max-w-2xl text-muted">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1.5 block text-[13px] font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
export function Check({ label, hint, className, ...p }: ComponentProps<"input"> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3", className)}>
      <input type="checkbox" className="mt-0.5 size-[18px] shrink-0 accent-ink" {...p} />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** The black, champagne and grey bar from the overview. */
export function SegmentBar({ segments, className }: { segments: { value: number; className: string; label: string }[]; className?: string }) {
  const total = Math.max(1, segments.reduce((a, s) => a + s.value, 0));
  return (
    <div role="img" aria-label={segments.map((s) => `${s.value} ${s.label}`).join(", ")} className={cn("h-4 overflow-hidden rounded-full bg-[#e4e2dc]", className)}>
      <div className="flex h-full origin-left animate-grow">
        {segments.map((s, i) => (
          <div
            key={s.label}
            title={`${s.value} ${s.label}`}
            style={{ width: `${(s.value / total) * 100}%`, zIndex: segments.length - i }}
            className={cn("relative h-full rounded-r-full", i > 0 && "-ml-2 box-content pl-2", s.className)}
          />
        ))}
      </div>
    </div>
  );
}
export function Bar({ value, max, tone = "ink", className }: { value: number; max: number; tone?: "ink" | "sand"; className?: string }) {
  return (
    <div className={cn("h-2.5 overflow-hidden rounded-full bg-fill", className)}>
      <div
        className={cn("h-full origin-left animate-grow rounded-full", tone === "ink" ? "bg-ink" : "bg-sand")}
        style={{ width: `${max ? Math.max(value ? 3 : 0, (value / max) * 100) : 0}%` }}
      />
    </div>
  );
}

export function Notice({ tone = "neutral", icon: Icon, children, className }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <div role={tone === "overdue" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-2xl px-4 py-3 text-sm", TONE[tone], className)}>
      {Icon && <Icon className="mt-0.5 size-4 shrink-0" />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** A row of links that behaves as tabs. Each tab is a real address, so it can be shared and reopened. */
export function TabLinks({ tabs, active }: { tabs: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <nav className="no-bar -mx-1 mb-5 flex gap-1 overflow-x-auto px-1 py-1">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cn(
            "inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-medium whitespace-nowrap transition-colors",
            t.key === active ? "bg-ink text-white" : "text-muted hover:bg-fill hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined && <span className={cn("tabular text-xs", t.key === active ? "text-white/70" : "text-muted")}>{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function Pager({ page, size, total, href }: { page: number; size: number; total: number; href: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (total === 0) return null;
  const from = (page - 1) * size + 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 text-[13px] text-muted">
      <span className="tabular">
        {from} to {Math.min(total, page * size)} of {total}
      </span>
      {pages > 1 && (
        <span className="flex items-center gap-2">
          {page > 1 && (
            <LinkButton href={href(page - 1)} variant="secondary" size="sm" scroll={false}>
              Previous
            </LinkButton>
          )}
          <span className="tabular px-1">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <LinkButton href={href(page + 1)} variant="secondary" size="sm" scroll={false}>
              Next
            </LinkButton>
          )}
        </span>
      )}
    </div>
  );
}
