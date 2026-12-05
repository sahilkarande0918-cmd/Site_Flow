# Progress and handover

State on 5 December 2026. Read this first when picking the project up again.

## What SiteFlow is

A drawing coordination and document control platform for construction companies. It answers four questions about every
drawing: who has it, since when, what it holds up, and what happens next. Full brief: `master_prompt.md` (on the
owner's machine only, the repository is public).

## Built and tested

| Area | Where | State |
| --- | --- | --- |
| Public front page, about, contact form | `app/page.tsx`, `components/public/` | Done |
| Login page with five accounts, switching, log out, reset | `app/login`, `server/auth/demo.ts` | Done |
| Five role dashboards on live data | `app/(workspace)/overview` | Done |
| Drawing register: search, filters, saved views, columns, bulk actions, export | `components/register`, `server/register.ts` | Done |
| Excel and CSV import with mapping, row checks, result report | `server/importer.ts` | Done |
| Bulk file upload matched by drawing number | `server/importer.ts` `matchFiles` | Done |
| Private files, signed links, checksum, type check | `server/storage.ts`, `server/files.ts` | Done, also run against an S3 server |
| Workflow engine, correction loop, holds, information requests | `server/workflow-rules.ts`, `server/workflow.ts` | Done |
| Revision locking, stamped copy with QR code, public check page | `drizzle/0001_integrity.sql`, `server/pdf/controlled.ts`, `app/verify` | Done |
| Review workspace: pins, boxes, threads, checklist, comparison | `components/drawing` | Done |
| Transmittals, acknowledgement, superseding, stop use on site | `server/transmittals.ts` | Done |
| Site queries with photographs, revision requests | `server/rfis.ts` | Done |
| Dependencies, loop prevention, graph, risk score | `server/items.ts`, `server/insights.ts` | Done |
| Reminders, escalation, digests, quiet hours, retries | `server/automation/` | Done |
| Notification centre, preferences, delivery log | `app/(workspace)/notifications`, `automation` | Done |
| Assistant, summaries, follow-up drafts, meeting actions | `server/ai/` | Done, checked live with Groq |
| Twelve reports in PDF, Excel, CSV | `server/reports.ts` | Done |
| Meetings: automatic agenda, notes, decisions, actions, minutes PDF | `server/meetings.ts` | Done |
| Business impact with client baseline | `server/analytics.ts` | Done |
| Settings, members, policies, system health, audit log | `server/settings.ts` | Done |
| Explainer video on the front page (2 min, Hinglish, subtitles) | `public/video/`, source in `video/` (local only) | Done, plays in the browser test |
| Docker self-hosting, CI workflow | `docker-compose.yml`, `.github/workflows/ci.yml` | Docker stack run successfully, all checks pass on GitHub Actions |

Evidence: 73 unit and integration tests on real PostgreSQL, 18 browser tests on a production build (desktop, tablet,
phone), no WCAG A or AA finding in an axe scan of 20 screens, measurements in `docs/PERFORMANCE.md`.

## Not done yet

1. **Deployment.** Nothing is deployed. Steps are in `docs/DEPLOYMENT.md`. It waits for the credentials below.
2. **Real email has never been sent.** The Brevo client is written and its failure handling is tested with a stand-in.
   It needs a Brevo key and a verified sender, then one live test.
3. **The cloud database and bucket have never been used.** The code ran on local PostgreSQL 19 and on an S3-compatible
   test server, not yet on Neon.
4. **Real sign-in for a production installation.** With `DEMO_MODE=false` the app stays closed on purpose. Better Auth
   has to be connected in `server/auth/session.ts` (`currentActor`) before a company uses it with real data. Invitations
   belong to the same step.
5. **Malware scanning.** The hook exists (`scan` in `server/files.ts`), no scanner is connected.
6. SMS and WhatsApp have no provider. They are off and say so.
7. A paid Vercel plan before SiteFlow is sold. The free plan is for personal or non-commercial use.

## Decisions worth knowing

- Hosting: Vercel's free plan as a demo project, a paid plan when it is sold (owner, 5 December 2026).
- Files go to Neon's object storage instead of Backblaze: one account less, no payment card. Nothing in the code changes.
- The scheduler calls every 30 minutes. Every 5 would use up Neon's free compute hours before the month ends.
- The front page and login page replace the brief's "enter the demo automatically". The owner asked for this later.
- One work item carries one drawing. Workflow history and audit log are one table (`audit_events`).
- Overdue, blocked and not acknowledged are calculated, never stored.
- A drawing releases the work that depends on it when it is shared as a reference or approved.
- Contractors see a drawing that is being revised simply as issued, with a stop notice if it is on hold.
- A person belongs to one organisation. Someone working for two companies needs two accounts for now.
- Muted text is darker than the brief's #797875, because that colour fails the contrast rule on ivory.
- AI text is shown only if every drawing number and figure in it also appears in the facts. Otherwise rules answer.
- Requests such as "approve this" never reach a model.

## Traps already met

- The explainer video is rebuilt from `video/` on the owner's machine (gitignored): `node video/capture.mjs` films the
  live site, `node build.mjs` and `npx hyperframes render` in `video/film` make the film. Camera tweens must never
  overlap or use `overwrite`: the renderer seeks, and an overwritten tween never comes back.
- Inside Next.js, `fetch(new Request(url, { body }))` sends the body in chunks without a length, and S3 answers 501. Every
  stamped copy failed on the live site while the storage script passed, because the script runs outside Next.js. Use
  `fetch(url, { body })`. Tests now check that lines are visible on the sheet, not that the loading sign is gone.
- `neon deploy` and `neon env pull` write the live database address into `.env.local`. Local work would then change live
  data. Use `--no-env-pull`. Live values belong in `.env.vercel`.
- A local database answers instantly and hides timing mistakes. A comment started while the previous one was being saved
  was lost. `E2E_URL=https://address npx playwright test demo-story` runs the whole demonstration against a real address.
- Inside a one-table Drizzle `select`, `${table.id}` in raw SQL loses its table name. Write `${table}.id` in subqueries.
- Newer browsers return a promise from `scrollIntoView`. Never return it from an effect.
- Very long shell commands fail on this Windows machine. Write files with the file tool.
- Groq writes typographic hyphens in drawing numbers. `plainText` in `server/ai/provider.ts` corrects them.
- `npm run demo:assets` must run after any change to `server/demo/plan.ts` or `drawing.ts`.
- A page rendered at build time has no nonce and its scripts are blocked. `force-dynamic` in `app/layout.tsx` prevents
  it. Local builds hide this, because they read `.env.local`.
- Next.js writes an `AGENTS.md` unless `agentRules: false` is set.
