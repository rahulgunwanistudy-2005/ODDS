# Decisions

| Decision | Rationale |
| --- | --- |
| Require a registered Forge app ID through the environment | A reusable source tree should not carry an unrelated app ID. The local validator supplies a disposable test value in its own process. |
| Keep AI off by default | An administrator chooses the projects and monthly credit cap. The throughput source and private forecasts run independently. |
| Use a real-clock resolution window | Issues can reopen. A transition to Done before the deadline is insufficient to finalize the outcome. |
| Use the current dashboard widget | Atlassian lists `dashboards:widget` as the replacement for the legacy Jira dashboard gadget. |
| Keep UTC as the initial project setting | Configure an IANA timezone if the owner's project calendar differs. Always preserve the timezone used to pin each question. |
| Use site observations for version release | A Jira version's release date is scheduled. The timestamp from a release event or timely observation establishes actual release. Treat late first observations conservatively. |
| Use an isolated TiDB process for integration | This exercises the production SQL schema while keeping mock app data and other workspace databases separate. |
| Stop at Forge registration terms | The existing CLI account can list its Developer Space. Registration requires fresh acceptance of developer terms and possible billing for excess usage. No agreement was accepted for Odds. |
| Evaluate the outside view on Apache's live Jira | The 5.8 GB archive could not be restored and audited in time. Due-date questions need only status and due-date changelogs, which the public API returns in full. The new protocol was committed before any outcome was computed. |
| Publish the null primary result | The outside view did not reliably beat a constant base rate while work was open. No filter or cell was changed afterwards. |
| Give the outside view a pool weight of 0.35 | An unfitted judgment. It lacks evidence of skill over a base rate, so local evidence should dominate when it exists. |
| Use the outside view for releases too | A new site needs a starting point for releases. The class is borrowed from dated issues and has not been validated for releases. A release never reads as done before Jira releases it. |
| First evaluation attempt stopped before producing output | Due dates with mistyped years such as 0015 failed in the timezone conversion. Dates are now parsed directly in UTC, as the protocol states. No result existed before this fix. |
| Make the Reality check delay configurable | The default stays 48 hours. The demo project uses 0 hours and a 50% threshold so a reviewer can see one in a single session. |
| Load the built backend before every deploy | The first hosted version crashed on load because Forge's bundler treats default imports of CommonJS packages differently from the type checker. `npm run check:backend` reproduces that failure locally. |
| Bundle the backend with esbuild before deploy | Forge's bundler could not emit output from the TypeScript configuration. `npm run deploy` builds `src/index.js` from `src/app.ts` first. |
