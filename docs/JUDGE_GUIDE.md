# Judge guide

## Build status

A registered app and Atlassian installation link are pending. Local screenshots show browser test data. Follow the hosted sequence after registration, development verification and creation of an unlicensed judge installation link.

## Install and enable

1. Install Odds on a Jira Software test site with Rovo available for the agent flow.
2. Open **Apps → Manage apps → Odds settings** as a Jira administrator. Enable a software project and set its time zone, key-issue label and on-track source. The default source uses Jira's In Progress status category.
3. Select **Load demo project** if you want to exercise several issue and release types. Let the status reach completion. Open **ODDSDEMO → Odds board**. Discovery also runs automatically on the queued project scan and Jira events.
4. For your own work, give an open epic a future due date in the enabled project. Open the issue's **Odds** panel. If the Jira event is delayed, use **Check Jira again** to queue discovery and refresh after processing.

## Inspect a live forecast

1. Select an assigned epic. Record a forecast with the slider and a private reason. Reload the panel as the same user, then open it as another user. Check that neither the first person's reason nor individual probability is visible. A third distinct contributor unlocks the team aggregate.
2. If the project has fewer than four complete weeks of history, look for the throughput availability message. An empty demo project should not produce credible simulated team history.
3. An assigned issue with On track and a low pool for at least 48 hours shows a **Reality check**. Apply **Move Jira date**, **Flag risk**, or **Hold date**. Record the pinned date before the action and check the tape afterward. The 48-hour condition runs on real elapsed time.
4. Set the epic to Done before the original deadline and keep it Done at that time. The deadline sweep finalizes the outcome. Reopen before the deadline to exercise the contrary outcome. For a quick scoring walk-through, declare a short-horizon agent ETA for an issue and wait past that ETA.
5. In **Apps → Odds home → Calibration**, inspect your resolved scores. In **Proof** and **Replay**, verify the evidence state. Published results and anonymous release episodes require a qualifying pre-registered run.

## Verify Rovo

Open Bookmaker and ask which releases are at risk. Request an explanation for a visible issue with odds history. Provide an issue key, an explicit ISO timestamp with offset, a confidence and a declared agent label, and ask Bookmaker to record it. In **Odds home → Agents** confirm the pending declaration, then the scored question after its UTC cutoff.

Use one inaccessible issue in the verification and check that Bookmaker returns no question or forecast details. Retest the product with project AI off and with Rovo disabled.
