"use client";
import { Check, CornerDownRight, Lock, MapPin, MessageSquare, RotateCcw, SquareDashed } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { Avatar, Badge, Button, Check as Tick, IconButton, Notice } from "@/components/ui";
import { api, useAction } from "@/lib/client";
import { cn } from "@/lib/cn";
import { REVISION_STATUS_LABEL, REVISION_TONE, type RevisionStatus, revLabel, type Status } from "@/lib/domain";
import { fmtDate, fmtDateTime, since } from "@/lib/time";
import type { ReviewComment } from "@/server/item-detail";
import type { AvailableAction } from "@/server/workflow-rules";
import { ActionBar } from "./actions";
import { type Mark, PdfView, type Shape, type ViewHandle } from "./pdf-view";

type Props = {
  item: { id: string; version: number; status: Status; label: string; owner: string | null; reviewer: string | null; assignee: string | null; dueDate: string | null; assigned: boolean };
  revision: { id: string; number: number; status: RevisionStatus; locked: boolean; notes: string; uploader: string | null; uploadedAt: Date | null; submittedAt: Date | null; approver: string | null; approvedAt: Date | null; checklist: boolean[]; ext: string; preview: boolean };
  revisions: { number: number; status: RevisionStatus; at: Date | null }[];
  comments: ReviewComment[];
  actions: AvailableAction[];
  people: { id: string; name: string; role: string }[];
  me: { id: string; canResolve: boolean };
  checklist: readonly string[];
  today: string;
  tz: string;
};
export function ReviewWorkspace({ item, revision: r, revisions, comments, actions, people, me, checklist, today, tz }: Props) {
  const { run, busy } = useAction();
  const view = useRef<ViewHandle>(null);
  const [tab, setTab] = useState<"comments" | "details">("comments");
  const [tool, setTool] = useState<"pin" | "rect" | null>(null);
  const [draft, setDraft] = useState<{ page: number; shape: Shape } | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [ticks, setTicks] = useState(r.checklist);
  const threads = useMemo(() => comments.filter((c) => !c.parentId).map((c, i) => ({ ...c, n: i + 1, replies: comments.filter((x) => x.parentId === c.id) })), [comments]);
  const open = threads.filter((t) => !t.resolvedAt).length;
  const marks: Mark[] = [
    ...threads.flatMap((t) => (t.shape ? [{ id: t.id, page: t.page ?? 1, shape: t.shape as Shape, n: t.n, resolved: !!t.resolvedAt, active: active === t.id }] : [])),
    ...(draft ? [{ id: "draft", page: draft.page, shape: draft.shape, n: threads.length + 1, resolved: false, active: true }] : []),
  ];
  const reviewing = actions.some((a) => a.action === "approve");

  const show = (id: string) => {
    if (id === "draft") return;
    setActive(id);
    setTab("comments");
    document.getElementById(`c-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  async function post(e: FormEvent<HTMLFormElement>, parentId?: string) {
    e.preventDefault();
    const el = e.currentTarget;
    const body = String(new FormData(el).get("body")).trim();
    if (!body) return;
    const ok = await run(() => api<{ id: string }>(`/api/items/${item.id}/comments`, { body: { revisionId: r.id, body, parentId, ...(parentId || !draft ? {} : draft) } }));
    if (!ok) return;
    // On a slow connection the next comment may already be under way. Clear only what was saved.
    if (String(new FormData(el).get("body")).trim() === body) el.reset();
    if (parentId) return setReply((x) => (x === parentId ? null : x));
    setDraft((d) => (d === draft ? null : d));
    setActive(ok.id);
  }

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_372px]">
      {r.preview ? (
        <PdfView
          ref={view}
          url={`/api/revisions/${r.id}/file`}
          kind={r.locked || r.ext === "pdf" ? "pdf" : "image"}
          download={`/api/revisions/${r.id}/file?download=1`}
          marks={marks}
          onMark={show}
          tool={tool}
          onDraw={(page, shape) => {
            setDraft({ page, shape });
            setTab("comments");
            setTool(null);
            setTimeout(() => document.getElementById("new-comment")?.focus(), 50);
          }}
          className="h-[68dvh] lg:sticky lg:top-[96px] lg:h-[calc(100dvh-150px)]"
          toolbar={
            !r.locked && (
              <>
                <span className="mx-1 h-5 w-px bg-line" />
                <IconButton label="Pin a comment" aria-pressed={tool === "pin"} className={cn("size-9", tool === "pin" && "bg-ink text-white hover:bg-ink-hover")} onClick={() => setTool(tool === "pin" ? null : "pin")}>
                  <MapPin />
                </IconButton>
                <IconButton label="Draw a box" aria-pressed={tool === "rect"} className={cn("size-9", tool === "rect" && "bg-ink text-white hover:bg-ink-hover")} onClick={() => setTool(tool === "rect" ? null : "rect")}>
                  <SquareDashed />
                </IconButton>
              </>
            )
          }
          banner={tool && <p className="bg-sand px-4 py-2 text-[13px] font-medium">{tool === "pin" ? "Click the place on the drawing you want to comment on" : "Drag a box around the area you want to comment on"}</p>}
        />
      ) : (
        <Notice className="min-h-40">
          This format cannot be shown in the browser. <a className="font-semibold underline" href={`/api/revisions/${r.id}/file?download=1`}>Download the file</a> to open it in your own software, or ask {item.assignee ?? "the preparer"} for a PDF. You can still write comments here.
        </Notice>
      )}

      <aside className="grid gap-3">
        <div className="rounded-card bg-card p-5">
          <div className="flex items-center gap-3">
            <span className={cn("tabular flex size-12 items-center justify-center rounded-xl text-lg font-semibold", r.locked ? "bg-ink text-white" : "bg-fill")}>{revLabel(r.number)}</span>
            <div className="min-w-0">
              <p className="font-semibold">{item.label}</p>
              <Badge tone={REVISION_TONE[r.status]}>
                {r.locked && <Lock className="size-3" />}
                {REVISION_STATUS_LABEL[r.status]}
              </Badge>
            </div>
          </div>
          {r.notes && <p className="mt-3 rounded-xl bg-workspace px-3 py-2 text-[13.5px]">{r.notes}</p>}
          <p className="mt-3 text-[13px] text-muted">{r.locked ? `Approved ${fmtDate(r.approvedAt, tz)} by ${r.approver}. This revision is final.` : r.submittedAt ? `${r.uploader} submitted it ${since(r.submittedAt)} ago. Reviewer: ${item.reviewer ?? "not set"}.` : `Draft by ${r.uploader}, not submitted yet.`}</p>
          {actions.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              <ActionBar key={ticks.join()} id={item.id} version={item.version} actions={actions} people={people} me={me.id} today={today} dueDate={item.dueDate} checklist={checklist} assigned={item.assigned} extra={{ checklist: ticks }} />
            </div>
          )}
        </div>

        <div className="rounded-card bg-card">
          <div className="flex gap-1 p-2" role="tablist">
            {(["comments", "details"] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("h-9 flex-1 rounded-full text-[13px] font-medium", tab === t ? "bg-ink text-white" : "text-muted hover:bg-fill")}>
                {t === "comments" ? `Comments${open ? `, ${open} open` : ""}` : "Checklist and revisions"}
              </button>
            ))}
          </div>
          {tab === "comments" ? (
            <div className="px-5 pb-5">
              {!r.locked && (
                <form onSubmit={(e) => post(e)} className="mb-4">
                  <textarea id="new-comment" name="body" rows={3} maxLength={4000} required aria-label="New comment" className="field !min-h-20" placeholder={draft ? "Comment for the marked place" : "Write a comment, or mark a place on the drawing first"} />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-xs text-muted">
                      {draft ? `Marked on page ${draft.page}` : "About the whole drawing"}
                      {draft && (
                        <button type="button" className="ml-2 underline" onClick={() => setDraft(null)}>
                          Remove mark
                        </button>
                      )}
                    </span>
                    <Button type="submit" size="sm" disabled={busy}>
                      Add comment
                    </Button>
                  </div>
                </form>
              )}
              <ol className="grid gap-2">
                {threads.map((t) => (
                  <li key={t.id} id={`c-${t.id}`} className={cn("rounded-2xl border p-3.5 transition-colors", active === t.id ? "border-ink" : "border-line", t.resolvedAt && "bg-workspace")}>
                    <button
                      type="button"
                      className="flex w-full gap-3 text-left"
                      onClick={() => {
                        setActive(t.id);
                        if (t.shape) view.current?.goTo(t.page ?? 1, t.shape.y);
                      }}
                    >
                      <span className={cn("tabular flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white", t.resolvedAt ? "bg-[#6d8659]" : "bg-overdue-ink")}>{t.n}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] text-muted">
                          <span className="font-medium text-text">{t.author}</span>, {fmtDateTime(t.createdAt, tz)}
                          {t.shape && t.page ? `, page ${t.page}` : ""}
                        </span>
                        <span className="mt-0.5 block whitespace-pre-wrap">{t.body}</span>
                      </span>
                    </button>
                    {t.replies.map((x) => (
                      <div key={x.id} className="mt-3 ml-9 flex gap-2.5">
                        <Avatar name={x.author} size={22} />
                        <p className="min-w-0 text-[13.5px]">
                          <span className="block text-xs text-muted">
                            {x.author}, {fmtDateTime(x.createdAt, tz)}
                          </span>
                          {x.body}
                        </p>
                      </div>
                    ))}
                    <div className="mt-2.5 ml-9 flex flex-wrap gap-3 text-[12.5px] font-medium">
                      {t.resolvedAt && (
                        <span className="flex items-center gap-1 text-approved-ink">
                          <Check className="size-3.5" /> Resolved by {t.resolvedBy}
                        </span>
                      )}
                      {!r.locked && (
                        <button type="button" onClick={() => setReply(reply === t.id ? null : t.id)} className="flex items-center gap-1 text-muted hover:text-ink">
                          <CornerDownRight className="size-3.5" /> Reply
                        </button>
                      )}
                      {(me.canResolve || t.authorId === me.id) && !r.locked && (
                        <button type="button" disabled={busy} onClick={() => run(() => api(`/api/comments/${t.id}`, { method: "PATCH", body: { resolved: !t.resolvedAt } }))} className="flex items-center gap-1 text-muted hover:text-ink">
                          {t.resolvedAt ? <RotateCcw className="size-3.5" /> : <Check className="size-3.5" />} {t.resolvedAt ? "Reopen" : "Resolve"}
                        </button>
                      )}
                    </div>
                    {reply === t.id && (
                      <form onSubmit={(e) => post(e, t.id)} className="mt-2.5 ml-9 flex gap-2">
                        <input name="body" required autoFocus maxLength={4000} aria-label="Reply" className="field !h-9" />
                        <Button type="submit" size="sm" className="h-9" disabled={busy}>
                          Send
                        </Button>
                      </form>
                    )}
                  </li>
                ))}
              </ol>
              {!threads.length && (
                <p className="flex flex-col items-center gap-2 py-8 text-center text-[13px] text-muted">
                  <MessageSquare className="size-5" /> {r.locked ? "No comment was made on this revision." : "No comment yet."}
                </p>
              )}
            </div>
          ) : (
            <div className="grid gap-6 px-5 pt-2 pb-5">
              <fieldset disabled={!reviewing} className="grid gap-2.5">
                <legend className="mb-2 text-[13px] font-medium">Review checklist</legend>
                {checklist.map((c, i) => (
                  <Tick key={c} label={c} checked={!!ticks[i]} onChange={(e) => setTicks(checklist.map((_, n) => (n === i ? e.target.checked : !!ticks[n])))} />
                ))}
                {reviewing && <p className="text-xs text-muted">Saved together with your decision.</p>}
              </fieldset>
              <div>
                <p className="mb-2 text-[13px] font-medium">Revisions</p>
                <ul className="grid gap-1">
                  {revisions.map((x) => (
                    <li key={x.number}>
                      <Link href={`/drawings/${item.id}/review?rev=${x.number}`} aria-current={x.number === r.number ? "true" : undefined} className={cn("flex items-center justify-between rounded-xl px-3 py-2 hover:bg-fill", x.number === r.number && "bg-fill")}>
                        <span className="font-medium">{revLabel(x.number)}</span>
                        <span className="text-[13px] text-muted">{fmtDate(x.at, tz)}</span>
                        <Badge tone={REVISION_TONE[x.status]}>{REVISION_STATUS_LABEL[x.status]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
