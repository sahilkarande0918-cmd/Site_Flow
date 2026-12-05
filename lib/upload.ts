"use client";
import { useCallback, useRef, useState } from "react";
import { api, ApiError } from "./client";
import { ALLOWED_EXT, extOf, MAX_FILE_BYTES } from "./domain";

export type Uploaded = { id: string; name: string; size: number; sha256: string; duplicates: { workItemId: string; label: string; name: string }[] };
type Target = { kind: "revision" | "attachment" | "rfi_photo" | "site_photo"; workItemId?: string; rfiId?: string };

/** Sends the bytes straight to storage with progress, then asks the server to verify what arrived. */
export async function uploadFile(file: File, target: Target, onProgress: (pct: number) => void, signal?: AbortSignal): Promise<Uploaded> {
  if (!ALLOWED_EXT[extOf(file.name)]) throw new ApiError(`${file.name} is not an accepted file type.`, 400, "type");
  if (file.size > MAX_FILE_BYTES) throw new ApiError(`${file.name} is larger than 100 MB.`, 400, "size");
  const up = await api<{ fileId: string; url: string; mime: string }>("/api/files", { body: { name: file.name, size: file.size, ...target } });
  try {
    await new Promise<void>((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("PUT", up.url);
      x.setRequestHeader("content-type", up.mime);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 96));
      x.onload = () => (x.status < 300 ? resolve() : reject(new ApiError("The upload failed. Please try again.", x.status, "upload")));
      x.onerror = () => reject(new ApiError("The connection was lost during the upload.", 0, "offline"));
      x.onabort = () => reject(new DOMException("Cancelled", "AbortError"));
      signal?.addEventListener("abort", () => x.abort());
      x.send(file);
    });
  } catch (e) {
    void api(`/api/files/${up.fileId}`, { method: "DELETE" }).catch(() => {});
    throw e;
  }
  const done = await api<Uploaded>(`/api/files/${up.fileId}`, { method: "POST" });
  onProgress(100);
  return done;
}

export function useUpload() {
  const [progress, setProgress] = useState<number | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const start = useCallback(async (file: File, target: Target) => {
    ctl.current = new AbortController();
    setProgress(0);
    try {
      return await uploadFile(file, target, setProgress, ctl.current.signal);
    } finally {
      setProgress(null);
    }
  }, []);
  return { progress, start, cancel: () => ctl.current?.abort() };
}
export const ACCEPT = Object.keys(ALLOWED_EXT).map((e) => `.${e}`).join(",");
