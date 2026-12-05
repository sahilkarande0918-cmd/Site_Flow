# Deployment

## Before you start

- Check that the host's terms allow your use. Vercel's free plan has been limited to personal, non-commercial projects.
  If a client evaluation does not qualify, use the Docker option below or a paid plan. Nothing here switches on a paid
  plan by itself.
- `DEMO_MODE=true` gives everyone with the address the five sample accounts, each visitor in a separate copy. Use it
  only for demonstrations and never with real documents.
- `DEMO_MODE=false` keeps the app closed until real sign-in is connected. See "Real use" below.

## Option A: Vercel, Neon, Backblaze B2, cron-job.org

1. **Database.** Create a Neon project in a region near your users. Put the pooled address into `DATABASE_URL` and the
   direct one into `DIRECT_DATABASE_URL`. Create the tables from your machine:
   `node --env-file=.env.vercel --import tsx scripts/migrate.ts`
2. **Files.** Create a private bucket and a key limited to it. Allow your address in the bucket's CORS rules:

   ```json
   [{
     "corsRuleName": "siteflow",
     "allowedOrigins": ["https://YOUR-ADDRESS"],
     "allowedOperations": ["s3_get", "s3_put", "s3_head"],
     "allowedHeaders": ["*"],
     "exposeHeaders": ["content-disposition"],
     "maxAgeSeconds": 3600
   }]
   ```

   Set `STORAGE_PROVIDER=s3`. Check it: `node --env-file=.env.vercel --import tsx scripts/check-storage.ts`
3. **App.** Import the GitHub repository in Vercel. Framework: Next.js, no other change. Paste `.env.vercel` into the
   environment variables. Deploy, then set `APP_URL` to the final address and deploy again, because QR codes, emails
   and the origin check use it.
4. **Scheduler.** On cron-job.org add a job: `POST https://YOUR-ADDRESS/api/cron`, every 5 minutes, header
   `Authorization: Bearer <CRON_SECRET>`. Settings, System health shows the last call.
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
