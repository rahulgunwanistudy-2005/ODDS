# Build status

The app runs in the Forge development environment on a real Jira site. The public installation link, video and submission are still open.

| Phase | State | Evidence or dependency |
| --- | --- | --- |
| 0 · Platform and data | Partial | Official contracts recorded. Manifest and Rovo skill validate locally. Apache and MongoDB dated-issue histories collected in full with digests. The larger Zenodo archive has not been restored. The app is registered. |
| 1 · Engine and evaluation | Outside view published | Shared engine and one pre-registered evaluation complete. The primary result was null and is published in the app and README. Backtests of the full pool, throughput and context forecasts, and Forge/API parity, have not been run. |
| 2 · Live backend | Core flows verified on a hosted site | Production DDL, concurrent append/dedupe, exact privacy threshold, scores and budget claims exercised on TiDB 8.5.1. On a hosted site: migrations, demo creation, issue and release events, live odds after a status change, the date and flag-risk write-backs with their comments, and a release settling on time. Realtime on its own, notifications and teammate permissions have not been checked there. Manual resolution is engine-only. Persistent pool snapshots and hosted latency remain open. |
| 3 · UI | Browser verified | All Jira surfaces are available as local previews, with light and dark screenshots. Playwright exercises forecasting, Reality checks, filters, demo controls and loading, empty, denied, error and resolved states. Nine Playwright cases passed, including browser and Node projection parity. Axe reported zero serious or critical violations on the checked views. Proof and Replay show real public Jira data. |
| 4 · Agents | Two prompts verified in Rovo | In Rovo, Bookmaker listed at-risk work and recorded an agent ETA after Rovo's own review step. The other prompts in `ROVO_CHECKS.md` have not been run. Agent attribution remains an explicit declaration. |
| 5 · Hardening | Partial | Unit/property coverage, TiDB integration, local browser checks, queue checkpoint logic, AI credit reservations and stable empty/error states. Hosted failure injection, end-to-end performance and clean-site verification are pending. |
| 6 · Submission | Draft materials | README, judge guide, Devpost draft and video plan are available. The app is deployed and installed in the development environment, and Forge reports it eligible for Runs on Atlassian. Judge link, video and submission are pending. |

## Local verification

- `npm run check` runs strict TypeScript, unit and backtest tests using generated fixtures, production Vite build, and the released Forge validator.
- `npm run coverage` enforces at least 95% engine line coverage.
- `npm run test:sql` targets an isolated local TiDB on port 4407 by default. It creates and removes a random test schema.
- `npm run test:ui` starts a localhost Vite server. It requires Playwright Chromium and a local environment that permits listening on localhost.
- `npm run bench` measures only in-process ledger reduction. It does not stand in for Forge SQL round trips or Realtime delivery.
- `npm run evaluate` refuses unless the exact protocol is committed. That command covers the full pool and has not been run. `npm run evaluate:outside` produced the published result.

## Release dependencies

The app is registered. `forge lint` passes with one warning: Forge will require an `app.rovo` field from 5 January 2027. Keep the judge app unlicensed.

These hosted behaviors still need a check: Realtime separately from polling, a second user's view and permissions, holding a date, moving a release date, the dashboard widget and the issue glance.
