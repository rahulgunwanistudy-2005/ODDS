# Design

The tape is the primary visual in an issue or replay. A thin grid shows the relationship between confidence, time and the pinned date. The time series has priority over the percentage readout so readers can distinguish a single low reading from a sustained change.

- Atlassian surface, text, subtle border, chart purple, and warning/negative semantic tokens carry the palette. Forge applies Jira's theme before render. The type system uses Atlassian's heading and body tokens with tabular numerals on dates and odds.
- Keep live summaries close to the chart. Open the series table on request. Use side-by-side sketch panels for Proof and Replay on desktop with one column on small screens.
- A compact table of dated work is the project board. Risk is communicated with a written label and probability in addition to color. The dashboard uses the same ranking in less space.
- The first layout sketch gave the issue tape, drivers and slider three equal containers. The implemented hierarchy gives the tape the width and makes the slider a clearly separated input rail. The issue context uses a text summary so the panel stays readable at narrow widths.
- Use visible keyboard focus, native controls, explicit chart labels and low-motion defaults. No decoration competes with the tape.
