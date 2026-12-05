# Credentials needed to go live

Put the values into `.env.vercel` in the project folder (git ignores it), then copy that file into the host's
environment settings. Never paste them into a file that is committed.

| Variable | Needed for | Where to get it | Status |
| --- | --- | --- | --- |
| `DATABASE_URL` | All data | neon.com, new project, "Pooled connection" string. Free plan: 1 GB per project on 5 Dec 2026 | **Missing** |
| `DIRECT_DATABASE_URL` | Creating the tables | Same page, pooling switched off | **Missing** |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | Uploaded drawings | backblaze.com B2: create a **private** bucket. Endpoint looks like `https://s3.eu-central-003.backblazeb2.com`, the region is `eu-central-003`. Neon Object Storage works as well | **Missing** |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Uploaded drawings | B2, Application Keys, new key limited to that bucket with read and write | **Missing** |
| `BREVO_API_KEY` | Sending emails | brevo.com, Settings, SMTP and API, API keys | **Missing** |
| `EMAIL_FROM_ADDRESS` | Sending emails | Brevo, Senders. The address must be verified there | **Missing** |
| `CONTACT_EMAIL` | Contact form on the front page | Your own inbox | **Missing** |
| `DEMO_EMAIL_TO` | Showing real emails in a demo | One address you own. Empty: demo emails are only shown in the app | Optional |
| `APP_URL` | Links, QR codes, security checks | The final address, for example `https://siteflow.vercel.app` | After the first deployment |
| `GROQ_API_KEY`, `GROQ_MODEL` | Assistant | console.groq.com | Provided, works |
| `SESSION_SECRET` | Signing sessions and file links | Generated, already in `.env.vercel` | Ready |
| `CRON_SECRET` | Protecting the scheduler address | Generated, already in `.env.vercel` | Ready |

Accounts without a key in a file:

- **Vercel**, to host the app. Connect the GitHub repository `Site_Flow`.
- **cron-job.org**, to call `POST /api/cron` every 5 minutes with the header `Authorization: Bearer <CRON_SECRET>`.

Without email credentials everything still works, and emails are shown in the app but not sent. Without S3 credentials a
Vercel deployment cannot store uploads, because its disk is not permanent. The database is required.

Keys that were ever pasted into a chat should be replaced in the provider's console before real client use.
