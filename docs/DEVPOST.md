# Devpost draft

**Entry** Odds for Jira  
**Category** Apps for Software Teams  
**Bonus** Best Agents

## Inspiration

A date can look safe in a Jira status report long after the team has learned otherwise. A dependency slips, the scope grows, or a person who knows the work gets pulled into another priority. The summary still says On track because a categorical status is easy to maintain and hard to challenge. Atlassian’s Loop calls this watermelon status reporting.

Odds began with a question a team can answer more precisely. What is the chance this work ships by the date we originally put in Jira?

## What it does

Odds creates a forecast question from an epic with a due date, a dated release, or a marked issue assigned to a version. Each question pins the date when it is created. Team members forecast from the issue panel with a slider and an optional private reason. Nobody else, including an administrator, can see an individual forecast. The team component only enters the pool after three people contribute.

A throughput model runs Monte Carlo simulations using the project’s resolved work. An optional Forge context forecaster reads masked issue evidence. It can surface a blocker or a scope change the throughput model cannot see. Quotes shown as drivers have to match actual evidence supplied to the model. A credit cap controls optional model usage, and the rest of the app works with AI disabled.

The Odds tape puts the probability series next to the original deadline and any later Jira date changes. When Jira continues to show On track while the odds remain low for 48 hours, the owner gets a Reality check. They can move the Jira date, flag the risk, or keep the date and leave a reason. The original forecast question keeps its deadline.

Jira then settles the question. An epic is judged by its status at the deadline, and a version by its observed release. Scoring accounts for how long each forecast was in effect, so a good early forecast earns more credit than a last-minute revision.

## Why agents matter

Bookmaker can find at-risk work and explain forecast moves using the same app permissions as the Jira interface. The reusable Odds skill asks agents to check delivery odds before promising a date. An agent can declare its own ETA with a confidence, which creates a question that Jira can score. This turns an agent’s promise into a reviewable record. The agent label is presented as a declaration made by the invoking Jira user.

## How it is built

Odds uses Forge Custom UI for the issue, project, settings, global and dashboard surfaces. Jira events and a scheduled sweep send work through an asynchronous queue. Forge SQL holds the question definitions, append-only ledger and derived scores. Realtime sends a refresh signal after an authorized change. The same TypeScript engine turns ledger events into live and historical tapes.

Separating a planned date from an observed release time was an important design choice. Jira can contain a current version date without recording when that date was originally chosen or when the release actually occurred. The historical protocol requires timestamped observations before the harness can use a record for evaluation. The same boundary applies to comments and scope changes. The model sees the evidence available at the forecast time.

## Evidence and current build

The local implementation has been exercised with a TiDB database and in browser tests in both Jira themes. The evaluation protocol defines a primary paired comparison against throughput, test splits by time and Jira site, and a separate 2026 cohort. Evaluation remains pending until the required pre-registration is committed. The release story will use the measured result, including an inconclusive or negative result if that is what the data shows.

The next release gates are a registered Forge installation, event and model verification, and a fresh-site walkthrough with real public release episodes. The available source previews demonstrate the product flow with labeled test fixtures.
