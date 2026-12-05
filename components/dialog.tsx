"use client";
import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button, IconButton } from "./ui";

/** A centred dialog on larger screens, a sheet from the bottom edge on phones. */
export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  note,
  children,
  wide,
}: {
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
  trigger?: ReactNode;
  title: string;
  note?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <D.Trigger asChild>{trigger}</D.Trigger>}
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 animate-fade bg-ink/35" />
        <D.Content
          aria-describedby={undefined}
          className={cn(
            "fixed z-50 flex max-h-[92dvh] w-full animate-rise flex-col overflow-hidden bg-workspace outline-none",
            "inset-x-0 bottom-0 rounded-t-panel sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:animate-fade sm:rounded-panel",
            wide ? "sm:max-w-3xl" : "sm:max-w-lg",
          )}
        >
          <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
            <div>
              <D.Title className="text-lg font-semibold">{title}</D.Title>
              {note && <p className="mt-1 text-[13px] text-muted">{note}</p>}
            </div>
            <D.Close asChild>
              <IconButton label="Close" className="-mt-1 -mr-1 size-9">
                <X />
              </IconButton>
            </D.Close>
          </div>
          <div className="overflow-y-auto px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Actions({ busy, disabled, label, onCancel, tone }: { busy: boolean; disabled?: boolean; label: string; onCancel?: () => void; tone?: "danger" }) {
  return (
    <div className="mt-6 flex justify-end gap-2">
      {onCancel && (
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      )}
      <Button type="submit" variant={tone ?? "primary"} disabled={busy || disabled}>
        {busy ? "Please wait" : label}
      </Button>
    </div>
  );
}
