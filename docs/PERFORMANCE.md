# Performance

Measured on 5 December 2026 with `npm run perf`: 10,000 synthetic work items with dependencies and history in one
project, PostgreSQL 19 and Node 24 on the development laptop (Windows 11), database on the same machine. A cloud database
adds network time to each query. Run it again on the real setup before promising anything.

| Operation | Median | Slowest |
| --- | ---: | ---: |
| Register, first page by deadline | 24 ms | 28 ms |
| Register, page 200 | 50 ms | 55 ms |
| Register, search by number | 16 ms | 20 ms |
| Register, blocked items | 31 ms | 47 ms |
| Register as MEP Engineer | 28 ms | 34 ms |
| Global search | 8 ms | 18 ms |
| Dashboard counts | 22 ms | 25 ms |
| Team workload | 8 ms | 14 ms |
| Eight-week trend | 62 ms | 65 ms |
| Bottleneck ranking | 77 ms | 95 ms |
| Change 200 deadlines, with history and reminders | 1,003 ms | 1,035 ms |
| One workflow step | 3 ms | 4 ms |
| Weekly report, PDF | 96 ms | 126 ms |
| Register export, 5,000 rows, Excel | 806 ms | 966 ms |

Creating a demo workspace takes about half a second. Assistant answers from Groq took about 1 to 2 seconds for two calls.

Known ceiling: the bottleneck ranking loads all open items of a project. Beyond tens of thousands, store it in a table.

## Free plans

Limits as read on 5 December 2026. Check them again, they change.

- Neon, per project: 1 GB database, 5 GB files, 5 GB transfer a month for both together, 100 compute hours a month. It
  sleeps after 5 idle minutes, so the first request is slower. At a limit it pauses until the next month, without a charge.
- Vercel: personal or non-commercial use only.
- Groq: limits per minute and day, shown in your account. Our own ceiling is `AI_DAILY_LIMIT`.
- Brevo: the free plan has a daily limit. Ours is `EMAIL_DAILY_LIMIT`, set to 250.
- cron-job.org: free. Every 30 minutes is right for Neon's free plan, see `DEPLOYMENT.md`.

Free plans are for demonstrating. A company in daily use should expect to pay for hosting, storage, backups, email and AI.
