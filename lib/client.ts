"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(url: string, o: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: o.method ?? (o.body === undefined ? "GET" : "POST"),
      headers: o.body === undefined || o.body instanceof FormData ? undefined : { "content-type": "application/json" },
      body: o.body === undefined ? undefined : o.body instanceof FormData ? o.body : JSON.stringify(o.body),
      signal: o.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("No connection. Check your internet and try again.", 0, "offline");
  }
  const data = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
  if (!res.ok) throw new ApiError(data?.error ?? "Something went wrong. Please try again.", res.status, data?.code ?? "");
  return data as T;
}

/** A full page load: used when the person or project changes, so nothing fetched before stays in memory. */
export function reloadTo(path: string) {
  window.location.assign(path);
}

/** Runs a change, shows the outcome, and reloads the server-rendered screen. `busy` stays true until it is up to date. */
export function useAction() {
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [refreshing, start] = useTransition();
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, done?: string | ((r: T) => string | void)): Promise<T | undefined> => {
      setWorking(true);
      try {
        const r = await fn();
        const msg = typeof done === "function" ? done(r) : done;
        if (msg) toast.success(msg);
        start(() => router.refresh());
        return r;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Something went wrong.");
        if (e instanceof ApiError && e.status === 409) start(() => router.refresh());
      } finally {
        setWorking(false);
      }
    },
    [router],
  );
  return { run, busy: working || refreshing };
}
