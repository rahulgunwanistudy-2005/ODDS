# Judge guide

About ten minutes. You need a Jira site where you are an administrator. Rovo is needed only for step 6.

## 1. Set up

1. Install Odds from the installation link.
2. Open **Jira settings → Apps → Odds settings**.
3. Select **Load demo project** and wait for it to finish. It creates an ordinary Jira project, `ODDSDEMO`, with 3 epics, 2 releases and 36 issues.

The demo project holds no fake history and no simulated users. Its settings raise a Reality check immediately, at odds below 50%. Other projects default to 48 hours and 40%.

## 2. See live odds

Open the **ODDSDEMO** project and choose **Odds board** from its tabs. If you don't see it, it is under **More**. Epics, releases and key issues appear with odds as the background job finishes. This can take a few minutes. Select **Refresh board** if needed.

These first odds are the *outside view*: how often dated issues in the same position made their date in public Jira history. Throughput joins after 4 full weeks of project history. Team odds join after 3 people forecast.

## 3. Forecast, then catch a green status

1. Open a demo epic. Select the **apps** button beside its title and choose **Odds** to show the panel. Move the slider and save. Only you can see it, and no administrator can.
2. Move the epic to **In Progress**. The odds change without a reload, usually within a minute, because the reference class changed. In Progress also counts as on track.
3. If the odds are below 50%, a **Reality check** appears. Choose **Move Jira date** and give a reason. Jira gets the new date and a comment. The tape keeps the original pinned date and marks the change.

## 4. Watch Jira settle a question

Release the **Pilot** version from the project's **Releases** page. Its question resolves as on time and its forecasters are scored. On **Odds board**, set **Show** to **Settled** to see the outcome. Epics resolve at the end of their due date, because an epic can be reopened before then.

## 5. Read the evidence

Open **Apps → Odds home**.

- **Proof** shows a pre-registered test on 1,774 public Jira issues, including a primary result that did not support our forecaster.
- **Replay** plays real, masked deadlines. Press **Play**.
- **Calibration** shows your own record once questions resolve.

## 6. Hold an agent to its word

Open Rovo, choose **Bookmaker** and ask:

- `Which work in ODDSDEMO is at risk?`
- `Declare that agent "Release helper" will finish ODDSDEMO-1 by <a time 15 minutes from now, with time zone> at 80% confidence.`

Rovo shows the details for review before anything is saved. Select **Confirm selected**.

The promise appears under **Odds home → Agents** and is scored against Jira after that time.

## 7. Try your own work

Enable one of your projects in **Odds settings**, then add a future due date to any epic. A question appears after Jira delivers the event. Nothing in the app depends on the demo project.
