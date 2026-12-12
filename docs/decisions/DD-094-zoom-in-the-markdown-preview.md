# DD-094: Zoom in the Markdown Preview

**Status**: Current.

**Question**: The `.swim` preview zooms (DD-056); a diagram in VS Code's Markdown preview
does not. How should a reader make one
diagram of a Markdown file larger or smaller there, and get back to its first size, while
the scroll sync of DD-055 stays right?

**Findings**:
- **What the Markdown preview allows.** The preview is VS Code's own webview. An
  extension adds a script to it (`markdown.previewScripts`) but cannot send that script a
  message, so commands with keys (Ctrl+= / Ctrl+- / Ctrl+0 in the `.swim` preview) cannot
  reach it; a key handled in the page also zooms the whole window (DD-056). The script
  cannot call `acquireVsCodeApi` either (VS Code's own script already has), so it has no
  state that outlives the page. What it has: the page, its elements, and the events.
- **How the page is drawn again.** After an edit VS Code puts the new HTML into the page
  and replaces every top-level element that differs (attributes other than `data-line`
  compared); a diagram changed by a zoom always differs, so it comes back as new elements
  at 100%. The script lives on; a `MutationObserver` sees the new elements before they are
  painted.
- **The anchors.** markdown.ts puts each line anchor at the row of its step less the lane
  names, less a margin of 8 px. When the drawing is scaled by `s`, the row and the lane
  names scale and the margin does not: the anchor belongs at `(top + 8) · s − 8`, plus the
  height of anything put above the scroll box. VS Code's scroll sync reads where the
  anchors are each time it scrolls (it keeps the list of elements per version, not their
  places), so moving them is enough. On every sample in both modes (1,122 anchors) none
  was clamped at 0 by markdown.ts (the least was 15 px), so the formula is exact; an
  anchor at 0 marks the top of the drawing (a title's line) and stays there.
- **Measured** (Chromium, the page as the extension builds it, with VS Code's
  `scroll-sync.ts`): with the editor's line revealed, the gap between the lane names and
  the row of the line's step is 8 px within 0.5 px at 100% and at 244%, also after a
  redraw at 156%; the step in view for every anchored line at 244%; the point under the
  pointer moves 0.25 px under Ctrl+wheel; the scroll sync of DD-055 at 100% unchanged
  (the first step of the editor's top line in view 92%).

**Decision**:
1. **Buttons above each diagram**, those of the `.swim` preview with its words (English
   or Japanese, as the diagram's text for screen readers): −, the percentage (click for
   100%, named "Actual size"), +, **Fit** and **Width**, in a toolbar named "Zoom"; real
   buttons, so Tab, Enter, and Space work. **Ctrl+wheel** (Cmd+wheel, a pinch) over a
   diagram zooms it around the pointer: sideways in the diagram's box, down the page by
   what grew above the pointer (VS Code's sync then gives the editor the lines in view, as
   for any scrolling of the preview). The buttons keep the middle of the box sideways and
   themselves where they are, so they can be clicked again. No keys: none can reach the
   page without also zooming the window.
2. **The same limits, step, and modes** as the `.swim` preview: 10% to 400%, ×1.25 a step;
   Fit (the whole diagram in the column and the view's height) and Width (the column) are
   modes, never above 100%, that follow the panel's size. The limits, the step, the words,
   and the drawing at a scale are one file for both previews (`vscode/zoom.js`, put into
   both scripts by `prepare.mjs`).
3. **Each diagram by itself**, its zoom kept in the page's script by the id of its body
   SVG (made from the block's name, or its number among unnamed blocks), so a redraw after
   an edit gives the new elements their zoom before they are painted. It lasts as long as
   the page: a preview opened again starts at 100%.
4. **The anchors are placed again** at every zoom and redraw, by the formula above; the
   lane names keep following the page (DD-055).
5. **Nothing in the npm package**: the buttons, the zoom, and the anchors' new places are
   all in the preview script of `vscode/`; the markdown-it plugin and `renderScrollable`
   are unchanged, with no new option.

**Results**: the visual check keeps the measures above (`markdownZoomCheck` in
`tools/visual-sync.mjs`) and each was seen to fail when broken on purpose (nine ways: the
anchors not placed again, the margin scaled, the buttons' height left out of the anchors,
the zoom lost in a redraw, one zoom for all diagrams, the point under the pointer not
kept, Fit not following the panel, the toolbar without a name, new diagrams not seen
after a redraw). The fast tier holds the shared limits, step, and words of the two
previews and the margin of markdown.ts and the script to each other. Horizontal lanes
with a title (`markdownHorizontalCheck`): zoomed to 195%, the anchors still bring each
line's row 8 px below the top of the view (within 2 px; seen failing with the margin
scaled and with the anchors not placed again), the lane names and the title zoom with
the rest, the lane names stick at the left of the box, the cursor's step is scrolled
into view sideways, and Fit shows the whole diagram. Under forced colors, light and dark
(`markdownZoomForcedColorsCheck`), the buttons have text in the color of button text and
a border that shows (seen failing without the border), and the pressed mode its outline.
The checks here reproduce the page,
VS Code's HTML in Chromium with VS Code's scroll sync, and imitate its way of drawing the
page again by replacing the elements. **In VS Code itself**, by hand: the zoom in the
Markdown preview, the `.swim` preview since its script shares `vscode/zoom.js`, and the
fix of the sideways scrolling of a diagram with horizontal lanes and a title.

**Alternatives considered**:
- Commands and keys as in the `.swim` preview → no way to reach the Markdown preview's
  script from the extension; keys handled in the page also zoom the window
- Plain keys (+, −, 0) while a diagram has focus → not what the `.swim` preview does, and
  the buttons already serve the keyboard; left until there is a need
- The buttons in the HTML of the markdown-it plugin → the published package would draw
  buttons that need a script to work in every other renderer; and a public option for it
- Anchors placed in CSS (`calc()` with a variable the script sets) → a change to the
  package's output for one consumer; moving a few elements is enough
- Measuring the rows in the drawing, as the `.swim` preview does → the same places, more
  work; the anchors already carry them at 100%
- Buttons that stick at the top while the page passes a tall diagram → they would cover
  the lane names or move the anchors; Ctrl+wheel works anywhere on the diagram
- Keeping the zoom across a reopened preview → the script has no state of its own
  (`acquireVsCodeApi` is VS Code's), and browser storage would mix up documents

**Rationale**: Zoom the way the `.swim` preview does, with what the Markdown preview lets
a script do: buttons and the wheel in the page, a zoom per diagram that a redraw keeps,
and the anchors moved with the drawing so the editor and the preview still agree.
