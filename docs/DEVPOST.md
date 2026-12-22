# Devpost entry

**Name:** Odds for Jira
**Tagline:** Status says on track. Odds tells you the chance it ships on time, then lets Jira keep score.
**Category:** Apps for Software Teams
**Bonus:** Best Agents

## The problem

We followed 1,774 dated issues across 77 Apache Jira projects, from the day each one got a due date. Only 34% were Done by that date. In 94% of the misses, the date in Jira had not moved before it passed.

Engineering leads and release managers plan around those dates. The people doing the work often know sooner, but "On track" has no field for doubt. Atlassian's Loop calls the result watermelon status reporting: green outside, red inside.

## What Odds does

Odds turns every dated epic, release and key issue in Jira into a question: will this ship by the date first promised?

- **Private team forecasts.** One slider in the issue panel. Nobody sees another person's forecast, including administrators. The team number appears once three people have forecast.
- **Machine forecasts.** Monte Carlo on the project's own throughput, an outside view from public Jira history so a new project has odds from the first day, and an optional Forge LLM forecaster that must quote its evidence.
- **Reality checks.** When Jira says on track and the odds disagree, the owner can move the date, flag the risk or hold with a reason.
- **Jira keeps score.** The original date stays pinned. When it passes or the release ships, Odds resolves the question and scores every forecaster.

## Agents that answer for their promises

Bookmaker, a Rovo agent, finds at-risk work and explains why odds moved. The reusable `odds-check` skill gives other agents the same six actions. An agent that takes on work can declare an ETA and a confidence, and Jira later scores it. Labels are shown as declared by the user who invoked the agent, because that is all the platform can confirm.

## We tested it, and published a null result

We committed the evaluation plan to git before computing a single outcome. The question was whether our outside view beats a constant base rate while work is still open. It did not do so reliably: the Brier difference was −0.0066, with a 95% interval from −0.0186 to +0.0082. Taking the due date at face value was far worse than either (0.647 against 0.218).

The app shows all of this on its Proof page. It also shaped the design: status and time left are not enough, so the outside view gets a low weight and Odds asks the people doing the work.

## How we built it

Odds is a Forge app with an issue panel, issue context, project page, global page, admin page and dashboard widget, all in Custom UI with Atlassian design tokens. Jira events and a five-minute trigger feed an async queue. Forge SQL stores an append-only ledger, and Realtime refreshes open panels. One TypeScript engine produces the live odds, the replays and the evaluation, so all three follow the same rules. The app declares no external network access.

## What was hard

- **Knowing what was true at the time.** Current Jira data leaks the future. Questions are rebuilt from changelogs, using only what was visible on each date.
- **Privacy in a pooled number.** A changing average can reveal a vote. Below three forecasters, Odds shows no team number and sends no refresh signal.
- **Dates that move.** If an edit reset the question, anyone could edit their way to a perfect record. Edits are recorded beside the original date.

## What's next

Backtest the full pool with team-like forecasts and the context model, under the second protocol already in the repository. Then test whether seeing the odds changes how early teams move their dates.
