"use client";
import dynamic from "next/dynamic";

export const DependencyGraph = dynamic(() => import("./graph"), { ssr: false, loading: () => <div className="h-[560px] animate-pulse bg-workspace" /> });
