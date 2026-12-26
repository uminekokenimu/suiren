# suiren beside Mermaid's swimlanes

Mermaid 13.0.0 draws swimlanes from text, and so does suiren. This page draws one flow
with both, lists what each has, and says how to repeat it.

## In short

**Take Mermaid when** you want one notation for many kinds of diagrams; when your page
already loads Mermaid; when you need one of its 44 shapes, a color for a single step, a
flow from bottom to top or right to left, or a drawing in plain text characters.

**Take suiren when** the flow needs phases, a heading over several lanes, a step that
several lanes do together, or step numbers; when the text should be checked for likely
mistakes; when two versions should be compared; or when long names are Japanese.

## The same flow in both

An IT incident: six lanes, 16 steps, 20 arrows. Both texts hold the same names, arrows,
and labels in the same order. suiren's text ([file](comparison/incident.swim)), 18 lines:

```swimlane comparison-suiren
# IT incident management
U = User
SD = Service Desk
L2 = L2 Support
DEV = Development
CAB = Change Board
OPS = Operations

U: Report Issue --> SD: Log Ticket --> SD: <Known Error?>
SD: <Known Error?> --Yes--> SD: Apply Workaround --> U: <Resolved?>
SD: <Known Error?> --No--> L2: Investigate --> L2: <Root Cause Found?>
L2: <Root Cause Found?> --Config--> OPS: Fix Configuration --> U: <Resolved?>
L2: <Root Cause Found?> --Bug--> DEV: Develop Fix --> DEV: Test Fix --> CAB: <Approve Change?>
L2: <Root Cause Found?> --Unknown--> L2: Escalate to Vendor --> L2: Investigate
CAB: <Approve Change?> --Yes--> OPS: Deploy to Production --> U: <Resolved?>
CAB: <Approve Change?> --No--> DEV: Develop Fix
U: <Resolved?> --Yes--> SD: Close Ticket --> SD: Send Survey
U: <Resolved?> --No--> SD: Reopen Ticket --> L2: Investigate
```

<!-- suiren:begin comparison-suiren -->
![IT incident management](diagrams/comparison-suiren.svg)
<!-- suiren:end -->

Mermaid's text ([file](comparison/incident.mmd)), 41 lines, one step on a line; `;` can
put several on one:

```text
%% IT incident management
swimlane
  subgraph U [User]
    report[Report Issue]
    resolved{Resolved?}
  end
  subgraph SD [Service Desk]
    log[Log Ticket]
    known{Known Error?}
    workaround[Apply Workaround]
    close[Close Ticket]
    survey[Send Survey]
    reopen[Reopen Ticket]
  end
  subgraph L2 [L2 Support]
    investigate[Investigate]
    cause{Root Cause Found?}
    escalate[Escalate to Vendor]
  end
  subgraph DEV [Development]
    develop[Develop Fix]
    test[Test Fix]
  end
  subgraph CAB [Change Board]
    approve{Approve Change?}
  end
  subgraph OPS [Operations]
    config[Fix Configuration]
    deploy[Deploy to Production]
  end

  report --> log --> known
  known -- Yes --> workaround --> resolved
  known -- No --> investigate --> cause
  cause -- Config --> config --> resolved
  cause -- Bug --> develop --> test --> approve
  cause -- Unknown --> escalate --> investigate
  approve -- Yes --> deploy --> resolved
  approve -- No --> develop
  resolved -- Yes --> close --> survey
  resolved -- No --> reopen --> investigate
```

![The same flow drawn by Mermaid 13.0.0](diagrams/comparison-mermaid.svg)

Both pictures have their tool's default look. What can be counted in them:

| Counted | suiren | Mermaid 13.0.0 |
|---------|--------|----------------|
| Width × height in px, text at 14 px | 1796 × 750 | 2297 × 1175 |
| Places where two arrows cross | 4 | 4 |
| Corners, each arrow followed from step to step | 19 | 26 |
| Arrows without a corner | 11 of 20 | 10 of 20 |

suiren joins arrows that lead to the same step, so a corner on a shared piece counts once
for each arrow. The small arcs with which Mermaid passes over a line are no corners.

## What each has

| | suiren | Mermaid 13.0.0 | Note |
|---|---|---|---|
| Other kinds of diagrams | none | yes | tried: sequence, class, state, ER, Gantt, pie, git graph, mind map, and 6 more |
| A web page without a build step | `render()` from an ES module | one script; it draws every `<pre class="mermaid">` | |
| Shapes of steps | 10 with the plain box | 44 names, each drawn in a lane | counted without other names for the same shape |
| Themes | `--theme` with `light`, `dark`, `auto`; `colors` in code | 11 tried, each another drawing | among them `default`, `dark`, `forest`, `neutral`, `base` |
| A color for a single step | no; `mark` draws it bold | `classDef` | |
| Direction | down; `--horizontal`: right | `TB`, `BT`, `LR`, `RL` | |
| Drawing in text characters | no | `render` with the format `ascii` | |
| Links on steps | `link` | `click` | |
| Without a browser | yes | yes, in Node.js 22 too | |
| Packages it depends on | none | 37, all under `@mermaid-js/` | the file `mermaid.min.js` works alone |
| Same input, same bytes | yes; it measures no text | yes when drawn twice in one place | Mermaid in Chromium: 2297 × 1175; in Node.js: 2299 × 1176 |
| A heading over several lanes | `group S, W = Our company` | no: the outer subgraph is the lane, the inner ones are boxes in it | Mermaid returns a warning |
| A step across lanes | `S+W: Review` | no: drawn in the first lane only | Mermaid returns a warning |
| Phases across the lanes | `phase Repair` | no notation found | the word is not in its bundle |
| Step numbers | `--numbered` | none found; typed into the names | `autonumber` becomes a step here |
| Likely mistakes that still draw | `suiren check`, with `--json` and fixes | warnings about its notation, such as a step in two lanes | an arrow to a mistyped id draws a new step, without a warning |
| Difference of two versions | `suiren diff`: a drawing and words; `--json`: data | no function for it | |
| Japanese names | broken between words and phrases | can break inside a word | `見積もりを承諾する?`: `見積もりを` / `承諾する?` (`--wrap-width 128`); Mermaid: `見積もりを承諾す` / `る?` |
| Lane names that stay in view | `renderScrollable()` | none found | the word `sticky` is not in its bundle |

## How to repeat it

suiren, in a clone of this repository after `npm install` and `npm run build`:

```sh
node dist/cli.js docs/comparison/incident.swim       # the drawing
node dist/cli.js markdown docs/COMPARISON.md         # the picture on this page
```

Mermaid: the npm package `mermaid`, version 13.0.0, the file `dist/mermaid.min.js`, with
the default configuration, in headless Chromium without a network. This page draws it:

```html
<pre class="mermaid">the text of incident.mmd, with > written as &gt;</pre>
<script src="mermaid.min.js"></script>
```

The stored picture is the `svg` that `mermaid.render("comparison", text)` returned there.
A `no` or `none found` above comes from a text drawn with that file, or from its content.

## As of

2026-12-26: Mermaid 13.0.0 (published 2026-12-16) and suiren 0.3.0. The facts are those of
these versions; others may differ.
