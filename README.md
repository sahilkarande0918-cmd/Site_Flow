# SiteFlow

From drawing to execution, without the delays.

SiteFlow tracks construction drawings from first draft to site. For every drawing it shows who has it, since when, what
it holds up and what happens next. It reminds people, locks approved revisions and gives the contractor only the current
controlled copy.

![Project overview](public/product/overview.png)

| Review on the drawing | Dependencies |
| --- | --- |
| ![Review](public/product/review.png) | ![Dependencies](docs/screenshots/dependencies.png) |
| **Register** | **Reports** |
| ![Register](docs/screenshots/register.png) | ![Report](docs/screenshots/report.png) |

## What it does

- Five roles: Project Manager, Architect, Structural Consultant, MEP Engineer, Contractor, each with their own overview
- Drawing register with search, filters, saved views, bulk changes, and Excel, PDF and CSV export
- Import of existing Excel registers, and bulk upload matched by drawing number
- Workflow with acknowledgements, review, corrections, approval, sign-off, issue and execution
- Comments and boxes on the sheet, revision comparison, locked revisions, stamped copies with a QR code
- Transmittals, site queries with photographs, controlled changes after approval, stop notices
- Dependency graph and a transparent risk score
- Automatic reminders and escalation that run on the server, with a delivery log
- Twelve reports, weekly agenda, minutes of meeting, comparison with your own figures from before
- An assistant that answers from project data, with links, and falls back to rules without AI

## Run it

You need Node.js 22 or newer. No other account or installation is required.

```
npm install
cp .env.example .env.local
npm run db:local      # keep this running, it starts a PostgreSQL from npm
npm run db:migrate    # in a second terminal
npm run dev
```

Open http://localhost:3000, choose Log in and pick a person. With Docker, `docker compose up -d db` replaces
`npm run db:local`.

Add a Groq key and model to `.env.local` for the assistant. Everything works without it.

## Check it

```
npm run lint
npm run typecheck
npm test
npm run build && npm run test:e2e
npm run perf
```

## Documents

[Progress and handover](docs/PROGRESS.md), [Requirements](docs/PRODUCT_REQUIREMENTS.md),
[Architecture](docs/ARCHITECTURE.md), [Workflow rules](docs/WORKFLOW_RULES.md),
[Permissions](docs/PERMISSIONS_MATRIX.md), [Security and limitations](docs/SECURITY.md),
[Design system](docs/DESIGN_SYSTEM.md), [Acceptance tests](docs/ACCEPTANCE_TESTS.md),
[Performance and free plans](docs/PERFORMANCE.md), [Credentials](docs/CREDENTIALS.md),
[Deployment](docs/DEPLOYMENT.md), [Demonstration guide](docs/DEMO_GUIDE.md)

## Status

The demonstration is complete. Real sign-in and malware scanning must be connected before it is used with real project
documents. All people, drawings and projects in the demo are invented, and every sample sheet says "Not for construction".
