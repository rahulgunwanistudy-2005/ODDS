# Pre-registration: the outside view

Protocol version 1, 22 December 2026. This file is committed before any outcome, base rate or score is computed on the collected data. Before any scoring, only the response schema, issue counts, and volumes by opening year and project were inspected. The separate protocol in `PREREGISTRATION.md` covers the full pool with the context forecaster and remains unrun.

## Question

When a Jira issue gets its first due date, how likely is it to be Done by that date, and does a simple reference-class forecast (the *outside view*) that reads only Jira's status, due date and calendar beat a constant base rate?

## Data

- Issues with a due date and full changelog from the public Apache Jira (`issues.apache.org/jira`), collected through its REST API. `jira.mongodb.org` is collected the same way as an unseen site. Only status changes, due-date changes, timestamps and project keys are kept. No names, text or comments.
- The search returns issues that have a due date at collection time. Issues whose date was later removed are missing. This is a selection effect and will be stated with the results.
- Record the SHA-256 of each input file in the result.

## Questions and outcomes

- One question per issue. It opens when the first due date is set, at creation or later. The deadline is the end of that day in UTC and never moves.
- Include a question when the issue is not Done at opening, the deadline is 1 to 365 days ahead, and the deadline is before collection. Exclude issues with a status that has no known category. Changelog entries that set no due date before or after are ignored.
- Outcome YES when the status category is Done at the deadline, reconstructed from the changelog. Otherwise NO. Reopened issues are judged by their state at the deadline.

## Splits

- Train: Apache questions with a deadline before 2019-01-01 UTC.
- Temporal test: Apache questions opened on or after 2019-01-01 UTC. Questions crossing the boundary are dropped.
- Unseen site: all MongoDB questions. Reported without inference, because it has fewer than 20 projects.

## Forecasters

- **Outside view.** A table fitted on train: share of YES among questions observed in each cell of stage (to do, in progress, done), whether the current Jira date has moved later than the pinned date or been removed, and days left (cut at 1, 3, 7, 14, 30, 60, 120). Each question counts once per cell it visits. Cells shrink toward stage by days left, then stage, then the overall rate, with a fixed prior strength of 20. Nothing is tuned.
- **Base rate.** The constant train share of YES.
- **Plan at face value.** A constant 0.99, the reading of a due date that nobody has flagged.

Forecasts pass through the same ledger, pool and scoring code that the Forge app runs.

## Metrics

- **Primary.** Paired difference in time-averaged Brier score, outside view minus base rate, on the temporal test, *while the work is still open*: the window ends at the first move to Done or at the deadline. Issues already marked Done are easy to forecast, so they do not count toward the primary metric. Mean over questions with a 95% percentile bootstrap interval that resamples projects, 2,000 replicates, seed `odds-outside-v1`.
- **Success.** The point difference and the upper bound are both below zero.
- **Secondary.** The same difference over the whole life of the question and against the plan at face value; log loss; calibration in ten equal-width bins at the midpoint of the open window with Wilson intervals; for NO outcomes, days between the forecast first staying below 0.5 for 48 hours and Jira first showing the slip (a later or removed date, or the deadline passing); the share of missed dates where Jira's date was never moved before it passed.

## Reporting

Results are written once and published whatever they show. No filter, cell or threshold changes after the first run. Any bug fix that forces a rerun is recorded in `docs/DECISIONS.md` with both results. Replay episodes are illustrative: from temporal-test questions with at least two recorded changes, order by the SHA-256 of the issue key and take the first five NO outcomes that had a warning and the first three YES outcomes.
