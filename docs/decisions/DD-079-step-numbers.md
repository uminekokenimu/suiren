# DD-079: Step Numbers

**Status**: Current. Follows DD-058 (finding 9) and DD-078: the fourth of the
swimlane features.

**Problem**: Written procedures are cited by number: "see step 7", "after step 3 the
ticket goes to L2". A runbook or a manual drawn as a swimlane diagram had no numbers,
so the text around it could not point into it. Numbers typed into the names were the
only way, with every renumbering by hand.

**Decision**:
1. **The word `numbered` on the first line numbers the steps** (`swimlane numbered`, in
   any order and case with the orientation and mode words; twice is an error, like a
   mode named twice). The option `numbered` (boolean) overrides the source in both
   directions, as `mode` and `orientation` do; the command line has `--numbered`.
   `ParseResult.numbered`.
2. **Every step of the work gets a number**: a rectangle, a decision, a subprocess, a
   timer, or a message. Starts, ends, fork/join bars, data stores, and documents get
   none: they are no steps of the work.
3. **The numbers count from 1 in the order in which the steps are first written** (the
   order of `ParseResult.nodes`, `stepNumbers` in `metrics.ts`). On purpose the order of
   the source, not of the layout: the numbers follow each path as the author wrote it
   (the main flow, then the exceptions), and they are the same in every mode,
   orientation, and width.
4. **Drawn as `N.` in bold, then a space, before the first line of the name**
   (`PositionedNode.number`; `<tspan font-weight="bold">`). The name wraps in the width
   that is left beside the number (all its lines, not only the first: one wrapping
   call, and the lines stay balanced), so the number never stands alone on a line; the
   size of the step includes the number, measured bold.
5. **The number is no part of the step's identity or name**: references, anchors,
   rename, links, and `suiren check` are untouched.
6. **Wherever the drawing or its description names a step, the number goes with it**:
   the description for screen readers begins with "Step 3." (「手順3。」) and names the
   steps before and after with their numbers ("Comes from: 2. Check"); the tags of
   connectors in the screen mode read "→ 7. Ship" and "7. Ship →". The tags are the
   only place the drawing names a step outside the step itself, and a reader who
   follows a tag looks for the number.

**Alternatives considered**:
- Numbers typed into names (possible before) → renumbering by hand after every new
  step, and the number becomes part of the identity: `3. Check` and `4. Check` are two
  steps, and every arrow to the step must repeat it
- The order of the layout (row by row, lane by lane) → it changes with the mode, the
  width, and the orientation, so a printed copy and a screen disagree; it jumps between
  parallel paths that the author wrote one after the other
- A badge on the corner of the shape (a circled number) → the corners of diamonds and
  pills lie outside the outline, where labels of arrows may sit, and arrows enter near
  corners; a prefix inside the shape needs no room the router knows of
- Numbering starts and ends too → they are no steps of the work; "step 1: start" is
  noise in a procedure
- A number per line for the first line only (the rest of the name at the full width) →
  the wrapping function wraps at one width; wrapping every line at the width beside the
  number costs a little room and keeps the block balanced
- Numbers on a line of their own with the name → the number would stand alone, which
  reads as a separate item

**Rationale**: The numbers are a fact about the order in which the author tells the
procedure, so they come from the source, and they are drawn where the reader looks for
them, before the name. Turning them on is one word, and the names stay what they were.

**Verification**: 29 changes made on purpose to the built code of numbers (the word on
the first line and its error, the kinds that are numbered, the count, the prefix and
its width, the wrapping beside it, the option and the flag, the drawing, the
connectors, the description) are each noticed by a test. The first run left five
unnoticed, and each got a test: the space after the number measured in the weight of
a marked name, a numbered step and a start of the same name in one diagram (the line
cache), a wrap width narrower than the number (half of it is kept, or nothing would
wrap), the number in the choice of a decision's lines, and the numbers in the text
that a width fit compares (a fit that would skip a wrap of a line beside a number).
The invariants hold every layout to numbers 1, 2, 3, … in the order of the steps and
on the steps of the work only.
