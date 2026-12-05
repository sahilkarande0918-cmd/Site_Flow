import { cn } from "@/lib/cn";

/** Two planes meeting like a folded drawing sheet and a roof line. Original to SiteFlow. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 32" aria-hidden className={cn("h-7 w-auto", className)} fill="currentColor">
      <path d="M13.6 1.5h9.2L9.2 30.5H0z" />
      <path d="M28.2 13.2 40 30.5H17.8z" />
    </svg>
  );
}
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 text-ink", className)}>
      <Mark />
      <span className="text-[19px] font-bold tracking-tight">SiteFlow</span>
    </span>
  );
}
