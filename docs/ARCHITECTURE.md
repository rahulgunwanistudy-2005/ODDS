# Architecture

## Entry points

The manifest exposes Jira issue panel and context, project and global pages, admin, and the current dashboard widget. A single Vite resource selects the surface from the trusted Forge module context. Route arguments remain untrusted. Every data path checks the caller's Jira visibility and stored project and subject identity. UI and Rovo share service functions.

Jira issue and version events enqueue bounded work. The five-minute trigger queues deadline sweeps and schedules project discovery once per hour. A project scan pages through Jira's enhanced JQL API and resumes from a queue event checkpoint. A per-invocation request bucket spreads calls, and a 429 maps to a Forge retry using the server's Retry-After header. Queue retries assume at-least-once delivery.

## State

The question table uses a stable identity for automatic questions and binary primary keys. A changed due date appends drift to the original question. The ledger uses per-question sequence keys and operation deduplication keys. Concurrent appenders retry sequence collisions. Realtime carries a refresh hint on a question-scoped signed channel. The client re-reads through the normal access check.

Resolution uses Jira issue/status history at the pinned time, version observations, or removal from the target. It persists a score per forecaster and question, with idempotent retries. An unreleased version before the date can reopen its question. The version release date remains a planned date. A release observed too late to establish its timing can remain pending.

The engine projects each public point with running log-odds sums. SQL persists the append-only source and score projection. Historical tapes still rebuild from paged ledger reads. A persistent pool snapshot cache and hosted end-to-end latency measurements remain release work.

## Models and evidence

The outside view looks up how often dated issues at the same stage, with the same time left and the same date-move state, were Done by their first due date in public Apache Jira history before 2019. Sparse cells shrink toward broader ones. It needs no local history, runs on each Jira event and sweep, and appends to the ledger only when its reference class changes. The same function produced the published evaluation. Releases borrow the issue classes, which has not been validated.

Monte Carlo resamples project throughput from up to twelve completed weeks. The model needs four complete weeks, including zero-completion weeks. In a tenant without that history the math source is unavailable. Releases use unresolved fixVersion scope. Epics use Jira child issues. Jira status and availability can differ from the available historical data.

The optional model has an installation-wide reservation cap, independent of Jira project settings. It sees masked text from the subject and a bounded set of timestamps, past issue activity, and broadly visible comments. A driver quote must appear in the masked evidence text. Prompts treat Jira text as data. Issue linkage contributes relation types, without fetching text from potentially restricted linked issues. There is no live outbound model call outside Forge.

For the full-pool protocol, historical intake and forecast calls run outside Forge. Data preparation has to establish historical release timing, scope and deadlines from observable events. Cached context outputs must match the committed protocol, the source digest and prompt digest. Proof and Replay can then use the same projection and scoring engine.

## Reality checks

A question must remain below the configured threshold while Jira shows on track for the project's configured delay, 48 hours by default. The assignee can act on an issue. Project administration is required for release write-back. The Jira edit and issue comment share a request. A version date write is recorded in the app audit because Jira versions do not have issue comments. A database claim prevents two owners from applying the same alert. An ambiguous upstream outcome leaves a claim for reconciliation to avoid a second write.
