# DD-045: Steps for Screen Readers and Keyboard Navigation

**See also**: the language of the diagram's own texts (as opposed to the generated words),
DD-117.

**Decision**:
- **Interactive diagrams are figures**: with `interactive: true` the root is
  `role="figure"` (named by the `<title>`, described by the `<desc>`) instead of
  `role="img"`, whose children screen readers never reach. Static diagrams stay one image
  (DD-013).
- **Every step is named and described**: each focusable step gets `role="img"`, its name
  as `aria-label`, its kind as `aria-roledescription` (step, decision, start, end, fork,
  join, subprocess, data store, document), and `aria-describedby` pointing to a `<desc>`
  with its lane, the steps before and after it (with arrow labels, loop-backs marked,
  long lists cut after 12 names), and the size of its traced path (DD-031): how many
  steps lead to it and follow from it. A linked step is described through its `<a>`.
  Arrows are `aria-hidden`, since the steps' descriptions name them.
- **Keyboard navigation along the flow** (`suiren/interactive`): the arrow keys move focus
  to the first step after (Down; Right with horizontal lanes, read from
  `data-orientation`), the first step before (Up; Left), or the next and previous
  alternatives, the other steps reached the same way (Left/Right; Up/Down). Arrows along
  the flow come before loop-backs. Moving focus also moves the visual trace.
- **Generated text in Japanese**: `locale: "ja"` (CLI `--locale ja`) writes the default
  title, the summary, and the step descriptions in Japanese and sets `lang="ja"`.
  English stays the default.

**Alternatives considered**:
- The whole traced path spelled out in every step's description → For large diagrams
  the text grows with steps times path length (megabytes for the 1000-line machine);
  counts plus the neighbors, and moving step by step, give the same information
- `role="button"` for steps → Enter does something only with `suiren/interactive`; a
  button that does nothing in a standalone SVG would mislead
- A live region announcing the trace → Needs script and duplicates what focus already
  announces

**Rationale**: Path tracing answered "how do we get here, and what happens next?" only
visually. Screen reader users now hear it on every step and can walk the flow; keyboard
users get the same walk with the trace following them.

**Addition (2026-12-10): how the English reads aloud.** Names hold commas, "and",
parentheses, and question marks (`Warehouse, main`, `In stock (now)?`), and the old
sentences put them in lists joined by commas and in parentheses, with answers in
parentheses after them: "Swimlane diagram with 2 lanes (Sales, Warehouse, main)" read as
three lanes, and an answer with a bracket stood in brackets. Screen readers read
quotation marks as a short pause or not at all, so quotes would not tell names apart
aloud; they pause at a semicolon and at a full stop, and braille shows both. So:
- **Names in a list are apart by semicolons**, everywhere: the lanes, the phases, the
  steps before and after, the names of a difference.
- **Short sentences instead of parentheses**: the summary is "Swimlane diagram with 2
  lanes: Sales; Warehouse, main. 2 phases: Intake; Work. 5 steps and 5 connections.";
  a group is a sentence of its own ("Group Our company: Sales; Warehouse."), in a step
  too ("Lane: Sales. Group: Our company."); a difference says "Added 1 lane: Finance.
  Added 3 arrows.".
- **An answer follows its step, in words, each way its own**: on the way out "Goes to:
  Ship if yes; Backorder notice if no.", on the way in "Comes from: In stock? answered
  yes." (as the Japanese has a form for each way, DD-120). A loop is "back to Check" on
  the way out and "Fix, looping back" on the way in; an added or removed arrow is ", by
  an added arrow".
- **No count of zero**: "Its path: 3 steps after." for the first step, nothing for a step
  alone.
The Japanese, which quotes names in 「」 (DD-120), is unchanged.

