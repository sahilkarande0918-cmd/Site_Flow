# Acceptance tests

`npm test` runs 73 tests against real PostgreSQL. `npm run build && npm run test:e2e` runs 18 browser tests against a
production build. Last full run: 5 December 2026, all passed. "Story" is `tests/e2e/demo-story.spec.ts`.

| # | Required test | Where |
| --- | --- | --- |
| 1 to 4 | PM creates, Architect is told, acknowledges, uploads | `lifecycle`, Story |
| 5 to 9 | Structural gets the reference, submits, correction, resubmission, approval | `lifecycle`, Story |
| 10 | Approved revision cannot be changed or deleted, also not in the database | `lifecycle` |
| 11 to 13 | Issue, acknowledgement, site query | `lifecycle`, Story |
| 14, 15 | New revision authorised, the old one unchanged | `lifecycle`, Story |
| 16 | Duplicate drawing number refused | `lifecycle`, `reports-import` |
| 17 | Duplicate file detected | `access` |
| 18 | Circular dependency refused | `lifecycle` |
| 19 to 21 | Reminders scheduled, sent once, cancelled when no longer needed | `automation` |
| 22 | Failed email is retried | `automation` |
| 23 | Report figures equal independent counts | `reports-import` |
| 24 | Import reports invalid rows | `reports-import`, `app.spec` |
| 25, 26 | Contractor and MEP cannot open what is not theirs | `access` |
| 27 | Other organisation refused | `access`, `app.spec` |
| 28 | Assistant cannot reach unauthorised data | `ai` |
| 29 | Groq failure falls back | `ai`, also seen live with a rate limit |
| 30, 31 | Account switching, closed outside demo mode | `app.spec` |
| 32 | Concurrent approvals | `lifecycle` |
| 33 | Expired file link refused | `access`, storage check |
| 34 | Acknowledgement on a phone | Story |
| 35 | Visitors cannot affect each other | `access`, `app.spec` |

Also covered: every screen of every role at 1440, 820 and 360 px without sideways scrolling or console errors, security
headers, forged sessions, foreign origins, planted instructions in titles, invented figures, keyboard search.

Checked by hand: PDFs of report, transmittal, minutes and stamped drawing. Docker stack from a clean build. Storage against
an S3-compatible server. Groq with a real key. An axe accessibility scan of 20 screens without A or AA findings.

Not tested: Brevo with a real account, Neon, Backblaze, Vercel, Safari and Firefox on real devices.
