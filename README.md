# Odds for Jira

**Status: On track. Your team: 23%.**

Odds gives dated Jira work a measurable chance of shipping on time. Team members contribute private forecasts. A throughput model estimates the odds from historical completions. An outside view, built from public Jira history, gives every question odds from the first day. An optional Forge context forecaster reads issue evidence the other models cannot see. Jira outcomes score forecasts against the original pinned deadline.

The percentage in the tagline is illustrative. The numbers below are measured.

**Why it matters.** We followed 1,774 dated issues across 77 Apache Jira projects from the day each got a due date. **34% were Done by that date.** In 94% of the misses, the Jira date had not moved before it passed. [How this was measured](#evidence)

![Odds issue panel, local preview](docs/screens/issue-light.png)

## Why Odds

Atlassian’s Loop describes *watermelon status reporting*, where green status conceals delivery trouble. An owner can keep the date, move the Jira date, or flag the risk when a Reality check appears. Odds preserves the original scoring date, so moving the Jira date cannot reset the forecast record. [Atlassian Loop](https://www.atlassian.com/loop/about/common-vocabulary)

Corporate forecasting experiments found that predictions from employees can add information to management estimates. Odds applies this idea to Jira with private probabilities, transparent scoring, and no stakes. The evaluation fits the log-odds pool on training questions and measures the result on held-out history. [Cowgill and Zitzewitz](https://business.columbia.edu/sites/default/files-efs/pubfiles/25925/CowgillCorporatePredictionMarkets.pdf), [Baron et al.](https://doi.org/10.1287/deca.2014.0293)

## Run locally

Use Node 22 or newer. Forge registration and deployment may require a newer patch level supported by the installed CLI.

```sh
npm ci
npm run check
npm run coverage
npm run dev
```

Open [the local issue panel](http://127.0.0.1:5173/?surface=panel) or [Odds home](http://127.0.0.1:5173/?surface=home). The preview uses explicit browser-test fixtures. Vite excludes the fixture module from the Forge build. For installation and authorized Jira checks, see [the judge guide](docs/JUDGE_GUIDE.md).

## One forecast engine

```mermaid
flowchart LR
  J[Jira issues, versions and status history] --> L[Forge queue and SQL ledger]
  F[Private forecasts, throughput, outside view and Forge LLM] --> L
  L --> E[TypeScript ledger reduction and scoring]
  R[Timestamped public Jira episodes] --> E
  E --> O[Live tape and Reality checks]
  E --> P[Proof and public Replay]
  E --> A[Bookmaker and agent track records]
```

| Forge surface | What it does |
| --- | --- |
| Issue panel and context | Tape, private forecast, pinned date, date drift, and Reality checks |
| Project page and dashboard widget | Risk ranking and visible status honesty |
| Global page | Proof, Replay, personal calibration, opt-in leaderboard and agent track records |
| Admin page | Opt in projects, map status fields, set the credit cap, and create the demo project |
| Jira triggers, scheduled trigger, queue and SQL | Discover, update and score questions against Jira |
| Rovo agent, skill and actions | Ask for odds, explain changes and declare a scored ETA |

Forecasts, reasons, and the installation-specific account pseudonyms stay in Forge SQL. The team pool starts with three distinct forecasters. Jira access is checked before question data reaches a UI or Rovo action. The application declares no external egress. Forge CLI eligibility and the Runs on Atlassian badge await registration and deployment. [Privacy details](docs/PRIVACY.md), [platform verification](docs/PLATFORM.md)

## Evidence

We pre-registered one question: does an outside view that reads only status, due date and days left beat a constant base rate while work is still open? The protocol was committed before any outcome was computed, and the result was written once.

**The answer was no, not reliably.** The table shows time-averaged Brier scores on 1,774 later Apache issues. Lower is better.

| Forecaster | While open | Whole life |
| --- | --- | --- |
| The plan at face value (99%) | 0.647 | 0.647 |
| Constant base rate | 0.224 | 0.224 |
| Outside view | 0.218 | 0.107 |

- **Primary result:** outside view minus base rate while open, −0.0066 (95% CI −0.0186 to +0.0082). The interval includes zero.
- **Whole life:** −0.1169 (95% CI −0.1266 to −0.1058). Much of this comes from knowing when work is marked Done, so it is a secondary result.
- **Against the plan:** −0.4292 while open (95% CI −0.5540 to −0.3424). Treating a due date as a promise is the worst forecast here.
- **Unseen site:** on 339 MongoDB issues the outside view was slightly worse than the base rate while open (+0.0031).

So the app treats the outside view as a starting point with a low weight, and lets the team and local throughput outweigh it. Status and time left are not enough. The missing information is in people's heads, which is what Odds collects.

Limits: Apache is open source, so company teams may differ. Issues whose due date was later removed are missing from the data, which may overstate the 94%. The team, throughput and context forecasts have not been backtested. A separate [protocol for the full pool](eval/PREREGISTRATION.md) is registered and has not been run.

[Protocol](eval/PREREGISTRATION-OUTSIDE-VIEW.md) · [full result](eval/results/proof.json) · [data notes](packages/backtest/DATA.md)

To check it, `npm run collect -- apache` and `npm run collect -- mongodb` download the current public data. Jira history keeps changing, so a new download gives slightly different counts. `npm run evaluate:outside` refuses to run if the protocol is not committed or a result already exists.

[Build and release status](docs/STATUS.md) · [Architecture](docs/ARCHITECTURE.md) · [MIT license](LICENSE)
