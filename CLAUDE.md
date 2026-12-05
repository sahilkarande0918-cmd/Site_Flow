# SiteFlow: working notes

Read `master_prompt.md` for the full brief (saved verbatim, kept out of git because the repository is public). This file holds what it does not: decisions and state.
What is done, what is not, and traps already met: `docs/PROGRESS.md`. Credentials still missing: `docs/CREDENTIALS.md`.

## Changes the owner asked for after the master prompt (these win)
- `/` is a public front page: what the platform does, how it works, about, contact. The app does not open straight
  into the demo. "Log in" leads to `/login`, where one of five accounts is chosen. The dashboard is `/overview`.
- Must work on any device.
- UI reference: `docs/reference/ui-reference.png` (local only, not in git).

## Rules that are easy to forget
- Git: use the configured author only. No AI co-author lines, no promotional footers, anywhere.
- Never Supabase, Cloudflare or Resend. Nothing that needs payment.
- Never claim something works without having run it.
- Ponytail: smallest reliable implementation, but never at the cost of access control, audit or data integrity.

## Where things are
- `lib/domain.ts` shared vocabulary. `lib/time.ts` dates.
- `server/workflow-rules.ts` the transition table (pure). `server/workflow.ts` applies it. `move()` is the only place a
  status or owner changes.
- `server/permissions.ts` `visibleItems(actor)` must be in every query that reads work items.
- `server/auth/session.ts` the seam for real sign-in.
- `server/automation/` reminders as durable jobs. `server/demo/` synthetic project.
- `drizzle/0001_integrity.sql` triggers that keep approved revisions, transmittals and audit rows immutable.

## Run
`npm run db:local` (leave running), `npm run db:migrate`, `npm run dev`. Tests: `npm test`, then `npm run build && npm run test:e2e`.
After changing `server/demo/plan.ts` or `drawing.ts`: `npm run demo:assets`.
