"use client";
import { CircleCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { api } from "@/lib/client";

export function ContactForm() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("busy");
    setError("");
    try {
      await api("/api/contact", { body: Object.fromEntries(new FormData(e.currentTarget)) });
      setState("done");
    } catch (x) {
      setError(x instanceof Error ? x.message : "Something went wrong.");
      setState("idle");
    }
  }
  if (state === "done")
    return (
      <div className="flex flex-col items-start justify-center gap-3 rounded-card bg-card p-8" role="status">
        <CircleCheck className="size-8 text-approved-ink" />
        <p className="text-xl font-semibold">Thank you. Your message has been saved.</p>
        <p className="text-muted">We will reply to the email address you gave.</p>
      </div>
    );
  return (
    <form onSubmit={submit} className="grid gap-4 rounded-card bg-card p-6 sm:grid-cols-2 sm:p-8">
      <Field label="Name">
        <input name="name" required minLength={2} autoComplete="name" className="field" />
      </Field>
      <Field label="Company">
        <input name="company" autoComplete="organization" className="field" />
      </Field>
      <Field label="Email">
        <input name="email" type="email" required autoComplete="email" className="field" />
      </Field>
      <Field label="Phone, if you prefer a call">
        <input name="phone" type="tel" autoComplete="tel" className="field" />
      </Field>
      <Field label="Message" className="sm:col-span-2">
        <textarea name="message" required minLength={10} rows={4} className="field" />
      </Field>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {error && (
        <Notice tone="overdue" className="sm:col-span-2">
          {error}
        </Notice>
      )}
      <Button type="submit" size="lg" disabled={state === "busy"} className="justify-self-start sm:col-span-2">
        {state === "busy" ? "Sending" : "Send message"}
      </Button>
    </form>
  );
}
