# Privacy

Odds stores installation-scoped question records, Jira references, pinned dates, forecast probabilities, private reasons, derived scores, and audit entries for write-back. It uses a random installation secret to derive stable account pseudonyms. Raw account IDs are used transiently for authorization and Jira actions. No forecast content, account ID or model evidence is intentionally logged.

A Jira user's private forecast and reason are returned only to that user's authenticated resolver. Browser payloads cannot choose the viewer. Administrators use the same read path. Before three distinct people forecast, the human component contributes neither a probability nor a public tape point. The public response omits individual forecasts even when there is a visible team component. Team numbers can reveal how the aggregate changes, so Odds suppresses realtime refresh hints caused by private votes below the minimum.

The leaderboard is opt-in. Aggregate scores use only questions the viewer can access, and human scores require a minimum visible resolved sample. Agents are labeled as declared by the invoking Jira user. The app does not infer the identity of an external caller from the label.

When enabled, the model receives masked Jira summaries, comments, field changes and link types. It excludes visibility-restricted comments exposed by the Jira API and omits text from linked issues. It persists the evidence fingerprint, output probability and grounded masked excerpts. Free-form text can contain identifying information beyond recognizable names, URLs, mentions and addresses. Project administrators control AI enablement.

The current implementation retains forecasts and audit entries for the life of the installation under Forge storage policy. Per-account deletion and configurable retention are release work. An uninstall follows Atlassian's storage lifecycle. [Forge hosted storage data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/)
