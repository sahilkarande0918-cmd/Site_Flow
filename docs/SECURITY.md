# Security

## In place

- Signed, HTTP-only session cookies. Membership and role are read again on every request.
- Access is checked on the server for every item, revision and file. Unknown and forbidden look the same.
- Organisations are separated in every query and by combined foreign keys in the database.
- Requests that change something must come from our own pages (origin check and SameSite cookies).
- Every input is validated with a schema. Queries are parameterised.
- Content-Security-Policy with a fresh nonce per page, no framing, no sniffing.
- Private storage, links signed for five minutes, uploads checked by size, extension, content and SHA-256. Stored files
  are served in a sandbox, and scripts in PDFs never run.
- Rate limits in PostgreSQL for changes, search, uploads, reports, AI, contact form and new demo copies.
- Locked revisions, approvals, transmittals and history cannot be changed by the application, also enforced by database
  triggers.
- AI tools are read-only, run as the signed-in person, and take no organisation, project or SQL. Text from drawings and
  comments is treated as data. Only file names and calculated facts are sent to the provider, never drawing files.
- Demo copies cannot send email to arbitrary people.
- Outside demo mode the app stays closed until sign-in is connected. Production refuses to run without a real
  `SESSION_SECRET`.
- CSV exports neutralise formulas. Logos accept PNG and JPG only.
- The QR page shows number, revision and status, nothing else.

## Known limitations

- No real sign-in yet. Account switching is a demonstration feature, not security.
- No malware scanner is connected. Files are recorded as "not scanned".
- A database administrator can bypass the triggers. The history is not a tamper-proof ledger.
- Approval in SiteFlow is a record, not a legal digital signature.
- Uploads are read into memory for verification, up to 100 MB each.
- PDF reports print Latin text only. Other scripts appear as "?".
- Password-protected PDFs cannot be shown or stamped.
- Rate limits trust `X-Forwarded-For`. Behind your own proxy, let the proxy set it.
- No independent security test has been done, and no certification is claimed.
- `npm audit` reports moderate findings in development tools (`drizzle-kit`). Production packages have none.
