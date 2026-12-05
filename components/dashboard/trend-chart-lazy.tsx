"use client";
import dynamic from "next/dynamic";

/** The chart library loads after the page is usable. */
export const TrendChart = dynamic(() => import("./trend-chart"), { ssr: false, loading: () => <div className="h-[236px] animate-pulse rounded-2xl bg-fill" /> });
