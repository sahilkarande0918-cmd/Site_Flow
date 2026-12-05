# Deployment

## Before you start

- Vercel's free plan is for "personal or non-commercial use" (terms, section 4, read on 5 December 2026). The owner runs
  this as a demo project on it and moves to a paid plan before selling. Nothing here switches on a paid plan by itself.
- `DEMO_MODE=true` gives everyone with the address the five sample accounts, each visitor in a separate copy. Use it
  only for demonstrations and never with real documents.
- `DEMO_MODE=false` keeps the app closed until real sign-in is connected. See "Real use" below.

## Option A: Vercel, Neon, GitHub scheduler

1. **Database.** Create a Neon project in Singapore, the nearest region to India that has both database and files.
   `vercel.json` runs the app in Singapore too, because every page makes several queries. Put the pooled address into `DATABASE_URL` and the direct one into `DIRECT_DATABASE_URL`. Create the
   tables from your machine: `node --env-file=.env.vercel --import tsx scripts/migrate.ts`
2. **Files.** Create a private bucket in the same Neon project, by hand or with `neon deploy --no-env-pull`, which
   applies `neon.ts`. Set `STORAGE_PROVIDER=s3`. The browser sends drawings
   straight to the bucket, so its CORS rules must allow GET, PUT and HEAD from your address. Check everything:
   `node --env-file=.env.vercel --import tsx scripts/check-storage.ts`
3. **App.** Import the GitHub repository in Vercel. Framework: Next.js, no other change. Paste `.env.vercel` into the
   environment variables. Deploy, then set `APP_URL` to the final address and deploy again, because QR codes, emails
   and the origin check use it.
4. **Scheduler.** `.github/workflows/reminders.yml` calls `POST /api/cron` every 30 minutes. It needs the repository secret
   `CRON_SECRET` and the repository variable `APP_URL`. `vercel.json` adds one call each morning. Settings, System health
   shows the last call. GitHub may start a scheduled run some minutes late, and stops schedules after 60 days without a
   commit (it sends an email first). Any other service that can send `Authorization: Bearer <CRON_SECRET>` works as well.
   Do not call more often on Neon's free plan: it sleeps after 5 idle minutes and includes 100 compute hours a month. A
   call every 5 minutes keeps it awake and uses about 180. For the same reason, do not point an uptime monitor at
   `/api/health`, which asks the database.
5. **Check.** Open the front page, log in as each person, upload a sample drawing, approve it, scan the QR code with a
   phone, and look at Automation and System health.

## Option B: one machine with Docker

```
cp .env.example .env      # set SESSION_SECRET, CRON_SECRET, POSTGRES_PASSWORD, APP_URL, DEMO_MODE
docker compose up -d --build
```

This starts PostgreSQL, creates the tables, starts the app on port 3000 and a scheduler that calls it every five
minutes. Drawings are kept in the `files` volume. Put a reverse proxy with HTTPS in front, and let it set
`X-Forwarded-For` itself, because rate limits use that address.

Back up two things together: the database (`docker compose exec db pg_dump -U siteflow siteflow`) and the `files` volume.

## Updating

Run the migration step, then deploy the new version. Migrations only add to the database.

## Real use: what must happen first

1. Connect sign-in in `currentActor` in `server/auth/session.ts`. Better Auth is the planned provider. Resolve its
   session to organisation, user and project and pass them to `loadActor`. Permissions need no change.
2. Connect a malware scanner in `scan` in `server/files.ts`.
3. Turn on database backups and test restoring one.
4. Use a paid plan where free limits or terms do not fit: hosting, storage, email, AI.
5. Agree who may keep which personal data and for how long.
6. Read the known limitations in `docs/SECURITY.md`.
