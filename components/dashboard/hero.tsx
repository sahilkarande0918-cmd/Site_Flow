"use client";
import { domAnimation, LazyMotion, useReducedMotion, useScroll, useTransform } from "motion/react";
import * as m from "motion/react-m";
import type { ReactNode } from "react";
import { Residence } from "@/components/art";

/** Project name and progress on the left, the building on the right. The building drifts slightly while scrolling. */
export function Hero({ children, crumb, title, note }: { children?: ReactNode; crumb: string; title: string; note: ReactNode }) {
  const still = useReducedMotion();
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 500], [0, still ? 0 : 46]);
  return (
    <LazyMotion features={domAnimation}>
      <section className="relative grid items-center gap-x-8 overflow-clip pb-5 md:grid-cols-[1.15fr_1fr] lg:pb-7">
        <div className="min-w-0">
          <p className="text-[14px] text-muted">{crumb}</p>
          <h1 className="mt-1 text-[32px] leading-[1.08] font-semibold tracking-[-0.03em] sm:text-[42px]">{title}</h1>
          <p className="mt-2 text-[15px] text-muted">{note}</p>
          {children}
        </div>
        <m.div style={{ y }} className="hidden w-full justify-self-end md:block">
          <Residence className="ml-auto w-full max-w-[560px]" />
        </m.div>
      </section>
    </LazyMotion>
  );
}
