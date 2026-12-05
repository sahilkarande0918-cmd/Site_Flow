# Architecture

One Next.js application, one PostgreSQL database, one private file store. No queue service, cache server or
microservice: PostgreSQL covers those needs at this size.

```
Browser ── pages (server-rendered) ──┐
        └─ /api route handlers ──────┤── server/*.ts services ── PostgreSQL
External scheduler ── /api/cron ─────┘            │
Browser ── signed links, direct ──────────── private file store
                                                  ├── Groq or Ollama (optional)
                                                  └── Brevo (optional)
```

| Layer | Files | Rule |
| --- | --- | --- |
| Pages | `app/(workspace)`, `components` | Read through services, never through raw tables without `visibleItems` |
| HTTP | `app/api`, `server/api.ts` | `route()` checks session, origin, role, rate limit and body, in this order |
| Services | `server/*.ts` | All rules live here. Each change is one transaction with its history row |
| Rules | `server/workflow-rules.ts` | Pure functions, used by the server to decide and by the screens to show buttons |
| Data | `server/db/schema.ts`, `drizzle/` | Constraints and triggers back up the rules that must never break |

## Data model

31 tables. The important ones:

- `organisations`, `users`, `projects`, `project_members` (role per project), `work_packages`
- `work_items`: one drawing or coordination task, with its present status, owner and deadline
- `drawing_revisions`, `files`, `approvals` (unique per revision and kind), `comments` (with page position)
- `work_item_dependencies`, `handoffs` (assignments and shared references)
- `transmittals`, `transmittal_items`, `transmittal_recipients`
- `rfis`, `revision_requests`, `meetings`, `meeting_entries`
- `notifications`, `notification_deliveries` (email outbox and log), `automation_jobs`, `automation_runs`
- `audit_events`: append-only history of everything, including workflow steps with owners and time spent

Simplifications against the brief's conceptual list: reviews are revisions plus approvals plus history, annotations are
comments with a position, workflow templates are code with per-project policy in `projects.settings`.

Integrity in the database: every project row carries its organisation, and combined foreign keys make links between
organisations impossible. Triggers refuse changes to locked revisions, stored files, approvals, transmittals and history.

## Concurrency

A change locks the work item's row, checks the version the person was looking at, and increases it. Two approvals at the
same moment leave one approval and one clear message. Dependency edits take one lock per project, so a loop cannot be
created from two sides.

## Automation

Moving an item schedules its reminders in the same transaction and cancels those that no longer apply. The scheduler
claims due jobs with `SKIP LOCKED` and a lease. Before sending, the state is checked again. A unique key per reminder
and person makes repeats harmless. Failures wait longer each time and stop after five attempts. Emails for one person
are combined. Quiet hours, working days, holidays and the project's timezone are respected.

## Files

The browser asks for a signed link, sends the file straight to storage, then asks the server to verify it: size,
content type and SHA-256. Every download checks access and gives a link that works for five minutes. With
`STORAGE_PROVIDER=local` the same links point to our own route. The stamped copy is made after approval, or when first
opened. The stamp sits on an added strip below the sheet and covers nothing.

## Assistant

Thirteen read-only tools run the same permission-aware queries as the screens. Groq and Ollama share one client. An
answer is shown only if every drawing number and figure in it appears in the tool results. Otherwise, and whenever the
provider is missing, slow or limited, the same tools answer by rule.

## Demo isolation

Each visitor gets their own organisation, created in about half a second with dates relative to today. Idle copies are
deleted by the scheduler. Sample drawings are shared, read-only files in `demo-assets/`.

## Replacing a part

Storage, email channels and the AI client each sit behind one small interface in `server/storage.ts`,
`server/email.ts` and `server/ai/provider.ts`. Sign-in has one entry point, `currentActor` in `server/auth/session.ts`.
