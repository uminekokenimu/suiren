# DD-055: Keeping the Previews in Step with the Editor

**Status**: Current. In the Markdown preview a zoomed diagram's anchors are placed again
by the preview script (DD-094). Of the functions of `anchors.ts` the package exports only
`lineAnchors` since DD-134; the others stay in the module for the previews.

**Question**: While writing a diagram in VS Code, does the preview show the part being
written? The scroll sync of an earlier prototype syncs two panes
through pixel anchors instead of line numbers; what can the previews learn from it?

**Findings**:
- **VS Code's Markdown preview** syncs scrolling through HTML elements with `code-line` and
  `data-line` (its `scroll-sync.ts`): between two such elements it interpolates by line. A
  diagram was one element (DD-052), so for a line inside a ```` ```swimlane ```` block it
  scrolled to the space *after* the diagram. Run with VS Code's own code in Chromium on five
  samples: while the editor's top line was in a block, **the diagram was in view 0% of the
  time**; tall diagrams also scrolled inside a box of their own that the page sync cannot
  reach. Steps are SVG, which VS Code's sync ignores (it takes HTML elements only).
- **The `.swim` preview** (DD-053) did not follow the editor at all.
- **The earlier prototype**: anchors are pairs of positions, the map between them is piecewise
  linear, anchors that would run backwards are dropped (the map must keep its order to work
  both ways), and an echo guard ignores the scroll events a pane's own scrolling causes.
  Its greedy filter (keep an anchor when it is not above the last one kept) keeps only 3 of
  15 anchors in one sample, where one step drawn low early on hides the rest; the longest
  run in order keeps 12.
- Measured with VS Code's code on the same documents (anchors at every step line, then
  only the greedy run, then the longest run): the step on the editor's top line was in view
  100%, 33–86%, and 90–100%. Every anchor gives exact positions one way but breaks VS
  Code's binary search the other way, because positions then go up and down.
- **Which step anchors a line** matters as much. Anchoring each line at the first step
  *first written* on it leaves the lines that only connect earlier steps
  (`SE: Self test ..> GW: Telemetry`) without an anchor: with the editor there, the preview
  showed the empty bottom of the drawing. Over every line that writes a step, in 13
  sample runs (9 samples, document and screen mode), the line's first step was in view
  44% of the time that way, 95% with the first step written on the line (new or not),
  and 92% with any one step of the line (more anchors kept, a step other than the first
  shown). The other way pays a little: steps in view written in the 30 lines the editor
  then shows, 95%, 88%, and 89%, since a line that connects earlier steps takes the
  place where they are drawn.
- **Steps side by side start at different heights**: a decision is taller than the box
  next to it, so ordering anchors by their shapes' tops drops one of them; ordering by the
  top of the row they share keeps both.

**Decision**:
1. **`locate()` lists every mention** (`SourceLocations.mentions`), so the steps written
   on a line are known. A new pure module `anchors.ts` gives `lineAnchors()` (one per line
   that writes a step: the first step written on it, where it is drawn, and the top of
   its row), `rowStarts()` (where the row of each step starts: the highest start of the
   steps centered with it), `increasingAnchors()` (the longest run whose positions never
   go back, by patience sorting), and `lineMap()`,
   `positionOfLine()`, `lineOfPosition()` (the piecewise linear map, as in
   the prototype's `buildMap` and `lookup`, without its virtual axis, which serves
   wheel-driven scrolling of two DOM panes; VS Code's editor is not one). It imports
   nothing at run time, so the preview scripts include it.
2. **Markdown option `lineAnchors`** (the VS Code extension turns it on): the diagram is
   drawn at full height, so the page's sync reaches all of it; one 1×1 px HTML anchor per
   line of the longest run, with the block token's classes (`code-line`) and `data-line`
   counted from 0 in the Markdown file, placed above its step's row by the height of the
   lane names, so the row lands just below them; and `data-suiren-lines` with the steps of
   every line. The Markdown preview's script marks the steps on the cursor's line (VS
   Code's `markdown.preview.markEditorSelection`), scrolls a wide diagram sideways to
   them, and keeps the lane names of a tall diagram in view by moving them as the page
   scrolls (the box no longer scrolls up and down, so CSS `sticky` cannot).
3. **The `.swim` preview follows the editor**: the editor's top line maps to a scroll
   position through the longest run of anchors, measured in the drawing (rows from the
   steps' boxes on screen, by `rowStarts()`); the steps on the
   cursor's line are marked, and the one under the cursor (by column) is scrolled into view
   while typing and after every redraw; scrolling the preview moves the editor to the line
   of what is shown. Echoes are dropped on both sides: the webview remembers the position
   it set and ignores a scroll event within 3 px of it (as the prototype does); the
   extension ignores the editor's scrolling for 200 ms after moving it (as VS Code's
   Markdown preview). Settings named as VS Code's Markdown preview ones:
   `suiren.preview.scrollPreviewWithEditor`, `suiren.preview.scrollEditorWithPreview`,
   `suiren.preview.markEditorSelection`.
4. **Scrolling stays in order, the cursor is exact**: the map never runs backwards, so the
   preview does not jump up and down while the editor scrolls; a step drawn out of order is
   found through the cursor instead.

**Results** (Chromium, VS Code's `scroll-sync.ts` for the Markdown preview; 13 sample
runs, every line that writes a step, before → after): the diagram in view while the
editor is in its block 0% → 100%; the first step of the editor's top line in view 0% →
82–100% (mean 94%), some step of it 0% → 82–100% (mean 96%); steps of the 30 lines the
editor shows in view 0% → 39–100% (mean 78%; the low end is a 2500 px screen-mode diagram
that cannot fit); steps in view written in the lines the editor then shows 67–97% →
69–95% (mean 83% → 87%). In the `.swim` preview: the steps on the cursor's line marked and
the one under it in view 100%, the first step of the editor's top line 92% (screen mode
85%), no echoes. The visual check keeps these (VS Code's code for the scroll sync and for
updating the page after an edit, and the morphdom it uses, are in `tools/vendor`, MIT),
and every check was seen to fail when broken on purpose: without anchors, anchors at the
first step first written on a line, anchors by their shapes' tops instead of rows (in
both previews), the greedy filter instead of the longest run, anchor lines counted from
1, without moving the lane names, without the echo guard, ignoring the cursor's column,
and not sending the preview's scrolling.

**Found on the way**: `node --test` runs test files in parallel processes, and two of them
rebuilt `vscode/dist/` (delete, then copy) at the same time; `prepare.mjs` now writes
each file whole (a temporary name, then a rename) and never deletes the folder.

**Alternatives considered**:
- Using the prototype itself → it scrolls two DOM panes with wheel handling; one side
  here is VS Code's editor, which a webview cannot drive that way; it is not on npm, and
  the core has no dependencies (DD-001). The idea is used: anchors, the map, the echo guard
- Anchors at every step line → exact for the editor's top line, but VS Code's search over
  positions needs them in order, and the preview would jump back while scrolling down
- The greedy filter of the prototype → one early step drawn low drops the rest
- Anchoring a line at the first step first written on it → lines that connect earlier
  steps get none, and the preview shows the wrong part (44% vs 95% above)
- Letting each line anchor at whichever of its steps keeps the longest run → more lines
  kept, but the line's first step less often in view (92%), for a costlier search
- Separate maps for the two ways (the place of what a line writes, and the lines that first
  write what is shown) → VS Code's Markdown preview uses one set of anchors both ways, and
  two maps would let the panes drift apart after each hand-over
- Scrolling the Markdown preview page from our script to the cursor's step → it would
  fight VS Code's own sync (it sends the page position back to the editor)
- Keeping the inner scroll box in the Markdown preview → its lower part is out of the page
  sync's reach
- Wheel smoothing, braking, and snapping (the prototype's wheel options) → the editor's
  wheel is VS Code's; in the preview alone they would make the two move differently

**Rationale**: Writing is looking at the step being written. Anchors at the steps, kept in
order, let both VS Code's sync and our own place the drawing by the text; the cursor finds
the exact step; echoes are cut so neither pane fights the other.
