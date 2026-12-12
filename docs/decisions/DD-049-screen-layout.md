# DD-049: Modes for Where a Diagram Is Read (Screen Layout)

**Status**: Current. The whole proposal was chosen; implemented as described below.

**Question**: Can steps sit at equal distances, each one row lower than the step before
it unless they happen at the same time? Diagrams read on a screen, scrolled, are hard to
follow with today's layout.

**Findings** (the 19 samples with vertical lanes, seen through a 1280 x 720 scroll box):
- **Today's default reads across, not down**: a handoff to another lane stays on the same
  row (DD-017), so only 64% of the forward arrows point down; a row holds several steps
  in a row, and their order runs left to right. In print the eye takes the whole sheet
  in; on a screen part of each row is scrolled away (15 of 19 samples are wider than the
  screen), and long lines run off the edge to steps nobody can see.
- **One step per row exists already** (`staircase: true`, CLI `--staircase`): every arrow
  then points down, so reading top to bottom is reading the order. Steps that happen at
  the same time share a row: a fork's branches and the packed parts of a kit; so do the
  alternatives after a decision, which happen instead of each other, not after each
  other. But the diagrams get 1.6 times as tall (2.23 screens instead of 1.40).
- **Combined with existing options it fits a screen**: staircase with closer rows
  (`rowHeight: 70`, raised to the routing minimum of 86) and the width fitted to the
  screen (`maxWidth: 1240`) keeps every arrow pointing down, needs 2.02 screens, makes
  6 instead of 15 samples wider than the screen, leaves 8 arrows longer than a screen
  instead of 12, and has the shortest lines (136k px instead of 151k, 1.20 bends per
  arrow).
- **Rows are not evenly spaced**: 100 of the 268 row gaps differ from the base pitch
  (86 px), because decisions, wrapped labels, and bars make their rows taller.
- **Some arrows still cross whole screens**: 5 loop-backs and 5 forward arrows are longer
  than a screen; on a screen their other end is out of sight.
- **A wrapping bug** showed up while fitting widths: balanced lines cut words in two
  ("Reques|t token"). Fixed with this study: words stay whole.

**Today's switches** (none of them says what the diagram is for):

| Group | Switches | Where |
|-------|----------|-------|
| Layout | `staircase`, `uniform`, `packedGroups`, `orientation`, `laneOrder`, `maxWidth`, `wrapWidth`, `rowHeight`, `lanePadding`, `fontSize` | API and CLI; only the orientation also in the file (`swimlane horizontal`) |
| Text widths | `fontFamily`, `textMetrics`, `textWidthScale` | API and CLI |
| Look | `theme`, `colors`, `darkColors` (CLI `--classic`) | API and CLI |
| Output | `interactive`, `locale`, `title`, `description`, `idPrefix`, `part`; `render()`, `renderScrollable()`, Markdown | API and CLI |

A good screen layout needs four layout switches at once (staircase, row height, width,
even rows), and nothing tells a reader of the file which ones the author meant.

**Decision**:
1. **A mode names the medium**: one word chooses the defaults of the layout switches for
   where the diagram is read. Every switch still works and overrides its mode.

   | Mode | For | Sets |
   |------|-----|------|
   | `document` (default, today's layout) | PDF, print, images in GitHub or wikis: the whole sheet at once | handoffs stay on their row (DD-017), rows grow one by one |
   | `screen` | Pages read by scrolling (`renderScrollable()`, inline Markdown, interactive diagrams) | one step per row, the closest rows routing allows, even rows (2), the width fitted to the screen (default 1240 px), connectors for long arrows (3) |
   | `overview` | Very large diagrams (hundreds of parts) seen as a whole | packed groups side by side, narrower text |

2. **Even rows** (`evenRows`, set by `screen`): every row the height of the tallest one,
   so steps follow each other at equal distances, like lines of text; in the samples
   about 8% taller than rows that grow one by one.
3. **Connectors for long arrows** (set by `screen`): an arrow whose ends are more than a
   screen apart is drawn as two short stubs with a tag naming the other end
   ("→ Create rollout" at the source, "Report failure →" at the target), as off-page
   connectors in flowcharts.
   In an interactive diagram the tag is a link that scrolls to the other end and traces
   the path (DD-031). Loop-backs keep their dashed style.
4. **Three independent choices**: the mode (where it is read), the orientation (which way
   the flow runs), and the theme (light, dark, auto) combine freely. A horizontal
   `screen` diagram puts one step per column, fits the height, and scrolls sideways with
   the lane names fixed at the left (DD-043).
5. **Written in the file, the API, or the command line**: the first line names it
   (`swimlane screen`, `swimlane horizontal screen`, in any order), the API takes
   `mode: "screen"`, the CLI `--mode screen`. An explicit switch wins over the file,
   the file over the default. `--staircase`, `--uniform`, and the other switches stay.
6. **What counts as "at the same time"**: a fork's branches and packed parts share a row,
   as today. Alternatives after a decision also share a row (they happen instead of each
   other, not after each other).

**Alternatives considered**:
- Making `staircase` the default → print and GitHub images get twice as tall; DD-017 chose
  the compact default for them, and the screen is a different medium, hence a mode
- Only switches, no modes → works, but the reader of a file cannot see the intent, and
  every author has to find the same four-switch combination
- A mode per kind of process (business, system, manufacturing) → the kind is in the
  content; what changes the layout is how the diagram is read
- A fixed row pitch for every layout → the default layout packs rows on purpose; even rows
  only help where the eye moves down step by step
- Scrolling the drawing sideways as well (sticky lane names at the left) → the lanes are
  the columns that give the flow its meaning; fitting the width keeps them all in view
- Splitting a long diagram into pages → the scroll box already shows one screen at a time,
  and links between diagrams (DD-024) do this where the author wants it

**Rationale**: A mode says what the diagram is for, in one word that the file can carry.
On a screen the reader sees one window of the diagram and follows it down.
One step per row turns the order into reading order, even rows give it a rhythm, the
width fit keeps every lane in view, and connectors replace the lines whose other end is
never on screen at the same time.

**Implementation**:
- `parse()` reads the mode words on the first line (`ParseResult.mode`); naming the mode or
  the orientation twice is a parse error. `layout()` takes `mode` and `evenRows`, resolves
  the mode (option, then file, then `document`), and fills in the mode's defaults under
  the explicit options: `screen` sets `staircase`, `evenRows`, `rowHeight: 70`, and with
  vertical lanes `maxWidth: 1240`; `overview` sets `packedGroups: "side"` and
  `wrapWidth: 120`. An unknown mode is a `RangeError`. The CLI takes `--mode` and
  `--even-rows`.
- The `document` mode returns exactly today's layout; other modes record `mode` in the
  layout result, and the SVG root carries `data-mode`.
- Connectors are marked after layout and routing (`PositionedEdge.connector`): an arrow is
  one when its ends are more than 1180 px apart across or 640 px along the flow (a
  1280 x 720 screen less margins). The route stays in the layout result, so the
  accessibility text and path tracing still know the arrow.
- The renderer draws a connector as two 18 px stubs along its first and last segments,
  with its line kind and heads, and two tags. A tag continues its stub where that is
  free, else sits beside the stub, and avoids steps, lines drawn in full, labels, and
  other tags. Junction dots and crossing gaps leave connectors out, since their lines are
  not drawn. With `interactive: true` each tag is a focusable link (`role="link"`); the
  arrow's group is then not hidden from screen readers.
- `suiren/interactive` moves focus to the other end on a click on a tag, or Enter or
  Space on a focused one; focus scrolls the step into view and traces its path.
- Sample: `examples/screen/iot-firmware-rollout.swim`. Tests: `test/modes.test.js`, plus
  CLI and interactive cases.
