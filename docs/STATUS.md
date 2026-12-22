# Build status

Local implementation and verification are available in this repository. Codegeist release gates remain open.

| Phase | State | Evidence or dependency |
| --- | --- | --- |
| 0 · Platform and data | Partial | Official contracts recorded. Forge manifest and Rovo skill validate locally. Zenodo metadata, ZIP directory, BSON prelude and one bounded issue sample inspected. The full download timed out and left a resumable partial archive. Full checksum, restore and cohort counts are pending. Forge registration reached a developer and excess-usage billing agreement. |
| 1 · Engine and evaluation | Local checks pass | Shared TypeScript engine, extraction from audited facts, intake, fit, metrics, paired report and Replay export implemented. The empirical runner refuses to operate until the exact pre-registration is committed. Source-to-facts normalization for complete release cohorts, clean 2026 collection, and Forge/API parity remain open. |
| 2 · Live backend | Repository verified | Production DDL, concurrent append/dedupe, exact privacy threshold, scores and budget claims exercised on TiDB 8.5.1. Jira Cloud triggers, permissions, write-back, notify, Realtime and demo creation still require an installation. Manual resolution is engine-only. Persistent pool snapshots and hosted latency remain open. |
| 3 · UI | Browser verified | All Jira surfaces are available as local previews, with light and dark screenshots. Playwright exercises forecasting, Reality checks, filters, demo controls and loading, empty, denied, error and resolved states. Nine Playwright cases passed, including browser and Node projection parity. Axe reported zero serious or critical violations on the checked views. Proof and public Replay display their pending states. |
| 4 · Agents | Wired, hosted verification pending | Bookmaker, the reusable capability and six actions share the live access checks. The hosted prompt script is prepared. Agent attribution remains an explicit declaration. |
| 5 · Hardening | Partial | Unit/property coverage, TiDB integration, local browser checks, queue checkpoint logic, AI credit reservations and stable empty/error states. Hosted failure injection, end-to-end performance and clean-site verification are pending. |
| 6 · Submission | Draft materials | README, judge guide, Devpost draft and video plan are available. Deployment, eligibility, judge link, video and submission are pending. |

## Local verification

- `npm run check` runs strict TypeScript, unit and backtest tests using generated fixtures, production Vite build, and the released Forge validator.
- `npm run coverage` enforces at least 95% engine line coverage.
- `npm run test:sql` targets an isolated local TiDB on port 4407 by default. It creates and removes a random test schema.
- `npm run test:ui` starts a localhost Vite server. It requires Playwright Chromium and a local environment that permits listening on localhost.
- `npm run bench` measures only in-process ledger reduction. It does not stand in for Forge SQL round trips or Realtime delivery.
- `npm run evaluate` refuses unless the exact protocol is committed. No empirical metrics or replay slices have been generated.

## Release dependencies

A Forge developer needs to accept Atlassian's registration and excess-usage billing terms. A new app ID can then be supplied as `ODDS_FORGE_APP_ID`, followed by `forge lint`, deployment, install and `forge eligibility`. Keep the judge app unlicensed.

The evaluation requires the exact pre-registration commit, complete checksummed inputs, audited as-of release chronology and dated snapshots, and provisioned model evaluation capacity. Holdout results, even if inconclusive, determine the final proof story.
