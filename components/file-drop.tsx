"use client";
import { FileText, UploadCloud, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { fmtBytes } from "@/lib/time";
import { ACCEPT } from "@/lib/upload";
import { IconButton } from "./ui";

/** A real file input under a large drop area, so it works by click, keyboard, touch, camera and drag. */
export function FileDrop({ files, onChange, accept = ACCEPT, multiple, hint, disabled, capture }: { files: File[]; onChange: (f: File[]) => void; accept?: string; multiple?: boolean; hint?: string; disabled?: boolean; capture?: boolean }) {
  const [over, setOver] = useState(false);
  return (
    <div>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) onChange(multiple ? [...files, ...e.dataTransfer.files] : [...e.dataTransfer.files].slice(0, 1));
        }}
        className={cn("flex cursor-pointer flex-col items-center rounded-2xl border-[1.5px] border-dashed border-[#cfcdc6] bg-card px-6 py-7 text-center transition-colors focus-within:border-ink hover:border-ink", over && "border-ink bg-sand-soft", disabled && "pointer-events-none opacity-50")}
      >
        <UploadCloud className="mb-2 size-6 text-muted" />
        <span className="font-medium">{capture ? "Take or choose photographs" : multiple ? "Choose files or drop them here" : "Choose a file or drop it here"}</span>
        {hint && <span className="mt-1 text-xs text-muted">{hint}</span>}
        <input
          type="file"
          className="sr-only"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            onChange(multiple ? [...files, ...f] : f);
            e.target.value = "";
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="mt-2 grid gap-1.5">
          {files.map((f, i) => (
            <li key={`${f.name}${i}`} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2">
              <FileText className="size-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-muted">{fmtBytes(f.size)}</span>
              {!disabled && (
                <IconButton label={`Remove ${f.name}`} className="size-7 bg-transparent" onClick={() => onChange(files.filter((_, n) => n !== i))}>
                  <X className="!size-4" />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
