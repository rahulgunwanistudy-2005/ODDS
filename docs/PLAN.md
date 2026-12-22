# Build plan

Build a tenant-scoped, Jira-native forecasting ledger. The same TypeScript engine will reduce live and historical events. A fresh installation must discover eligible Jira work without a seeded ID. Private forecasts must stay private even when the viewer is an administrator.

1. Confirm the competition rules and Forge contracts. Identify which contracts require an installed development site.
2. Freeze the evaluation protocol before any measured run. Build extraction and evaluation tools with invented unit-test fixtures only. The current worktree must remain uncommitted, so a qualifying evaluation cannot run in this session.
3. Implement and test the engine, lifecycle, Jira authorization, storage, scheduled jobs and write-back flows.
4. Build and verify the issue, project, home, admin and dashboard surfaces, then wire Rovo actions through the same access checks.
5. Run local checks, document installed-site gates, and prepare release material supported by the evidence available.

Primary risks are outcome leakage from current Jira state, leaking restricted issues through pooled data, lost updates during overlapping events, Forge invocation limits, and assuming capabilities based on documentation alone. See STATUS.md for release gates and PLATFORM.md for contract evidence.
