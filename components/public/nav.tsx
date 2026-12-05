"use client";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { buttonClass, IconButton } from "@/components/ui";

const LINKS = [
  ["What it does", "#what"],
  ["How it works", "#how"],
  ["About", "#about"],
  ["Contact", "#contact"],
];
export function PublicNav({ enter }: { enter: { href: string; label: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 bg-workspace/92 backdrop-blur-sm">
      <div className="flex h-[72px] items-center justify-between gap-4 px-5 sm:px-10 lg:px-14">
        <Link href="/" aria-label="SiteFlow front page">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {LINKS.map(([t, h]) => (
            <a key={h} href={h} className="rounded-full px-4 py-2 text-sm font-medium text-muted transition-colors hover:bg-fill hover:text-ink">
              {t}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Link href={enter.href} className={buttonClass({ size: "md" })}>
            {enter.label}
          </Link>
          <IconButton label={open ? "Close menu" : "Open menu"} aria-expanded={open} className="md:hidden" onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </IconButton>
        </div>
      </div>
      {open && (
        <nav className="animate-fade border-t border-line px-5 py-3 md:hidden" aria-label="Main">
          {LINKS.map(([t, h]) => (
            <a key={h} href={h} onClick={() => setOpen(false)} className="block py-3 text-[17px] font-medium">
              {t}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
