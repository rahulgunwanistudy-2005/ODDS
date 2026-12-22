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
| Preserve an unmeasured Proof and Replay state | The archive sample confirms the schema shape. It cannot establish an eligible cohort or measured result. |
| Stop at Forge registration terms | The existing CLI account can list its Developer Space. Registration requires fresh acceptance of developer terms and possible billing for excess usage. No agreement was accepted for Odds. |
