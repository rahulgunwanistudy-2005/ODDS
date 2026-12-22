# Odds for Jira

**Status: On track. Your team: 23%.**

Odds gives dated Jira work a measurable chance of shipping on time. Team members contribute private forecasts. A throughput model estimates the odds from historical completions. An optional Forge context forecaster reads issue evidence the throughput model cannot see. Jira outcomes score forecasts against the original pinned deadline.

The percentage in the tagline is illustrative. The Proof page is awaiting a pre-registered evaluation.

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
  F[Private forecasts, throughput and Forge LLM] --> L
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

The evaluation protocol defines held-out Jira sites, temporal and clean cohorts, matched time-averaged Brier scores, and clustered confidence intervals. The runner requires a committed copy before it produces prediction requests or a report. Proof and public Replay remain empty until eligible artifacts exist. [Protocol](eval/PREREGISTRATION.md), [data intake](packages/backtest/DATA.md)

Public Jira data is by Lloyd Montgomery, Clara Lüders and Walid Maalej, *The Public Jira Dataset*, version 7, under CC BY 4.0. [Zenodo record](https://doi.org/10.5281/zenodo.15719919), [license](https://creativecommons.org/licenses/by/4.0/)

[Build and release status](docs/STATUS.md) · [Architecture](docs/ARCHITECTURE.md) · [MIT license](LICENSE)
