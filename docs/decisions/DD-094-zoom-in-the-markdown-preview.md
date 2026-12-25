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
- **How the page is updated.** After an edit VS Code patches the page in place (morphdom,
  in its `preview-src/index.ts`): an element that differs from the new HTML (attributes
  other than `data-line` compared) stays, and gets the new attributes and children. A
  diagram with buttons always differs, so its block keeps its element and loses the
  buttons, the zoom, the moved anchors, the shift of its lane names, and the mark of the
  cursor's line. Elements with an id, as the SVGs, are matched by it across the page, and
  other elements by their place, so when a diagram comes or goes the block of one becomes
  the block of another. Only a diagram that had no counterpart comes as new elements. The
  script lives on, and VS Code sends the page the event `vscode.markdown.updateContent` in
  the same task as the patch, before anything is painted.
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
3. **Each diagram by itself**, its zoom and its place sideways kept in the page's script
   by the diagram. They last as long as the page: a preview opened again starts at 100%.
   After an edit a diagram is known again by the id of its body SVG (made from the
   block's name, or its number among unnamed blocks) and its words together; by its words
   alone where the id is a number, since a diagram added or removed ahead moves the
   numbers (equal diagrams by their order); and by the id alone where its words changed.
   An unnamed diagram edited in the same update as one is added ahead starts at 100%, or
   with the zoom of the one that had its number and is gone.
4. **An element says what is drawn in it, and says no more than that.** The script assumes
   neither that an update brings new elements nor that an element stays the same
   diagram's. What is true of a drawing is an attribute on its element (the scale on the
   block, the first place on an anchor), which a patch takes away with the drawing: a
   block without the scale is one to give buttons, zoom, and place, whether it is new or
   patched. What outlives an edit is kept in a record of the diagram. Events are listened to on
   the page, never on an element of a diagram, so nothing is listened to twice and no
   element keeps a listener of what it was. The script does this at VS Code's event, and
   a `MutationObserver` does it for the first content.
5. **The anchors are placed again** at every zoom and update, by the formula above; the
   lane names keep following the page, and the cursor's steps are marked again (DD-055).
6. **Nothing in the npm package**: the buttons, the zoom, and the anchors' new places are
   all in the preview script of `vscode/`; the markdown-it plugin and `renderScrollable`
   are unchanged, with no new option.

**Results**: the visual check keeps the measures above (`markdownZoomCheck` in
`tools/visual-sync.mjs`) and each was seen to fail when broken on purpose (the
anchors not placed again, the margin scaled, the buttons' height left out of the anchors,
one zoom for all diagrams, the point under the pointer not kept, Fit not following the
panel, the toolbar without a name). Edits (`markdownEditCheck`): the page is updated by
VS Code's own code with its morphdom (`tools/vendor`), for text outside the diagrams, a
step renamed, steps added and removed, lines added above, a diagram added and removed, an
error and its mending, and another document; after each, every diagram has its buttons,
its zoom (Fit and Width pressed and fitted to the new drawing), and its place sideways
before the page is painted, the anchors are at the rows of the new drawing, the lane
names in view, the cursor's steps marked, and one click or key acts once; diagrams
without a name keep their zoom and place when one comes or goes ahead of them
(`markdownUnnamedCheck`) (seen to fail
on a script that expects new elements, and when broken on purpose in eight ways). The fast tier holds the shared limits, step, and words of the two
previews and the margin of markdown.ts and the script to each other. Horizontal lanes
with a title (`markdownHorizontalCheck`): zoomed to 195%, the anchors still bring each
line's row 8 px below the top of the view (within 2 px; seen failing with the margin
scaled and with the anchors not placed again), the lane names and the title zoom with
the rest, the lane names stick at the left of the box, the cursor's step is scrolled
into view sideways, and Fit shows the whole diagram. Under forced colors, light and dark
(`markdownZoomForcedColorsCheck`), the buttons have text in the color of button text and
a border that shows (seen failing without the border), and the pressed mode its outline.
The checks here reproduce the page: VS Code's HTML in Chromium, with VS Code's scroll
sync and update. **In VS Code itself**, by hand: the zoom in the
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
- What the script knows of an element kept in the script (maps by element) → an element
  outlives its drawing, so the map says what is no longer true; the attribute goes with
  the drawing
- Keeping the zoom across a reopened preview → the script has no state of its own
  (`acquireVsCodeApi` is VS Code's), and browser storage would mix up documents

**Rationale**: Zoom the way the `.swim` preview does, with what the Markdown preview lets
a script do: buttons and the wheel in the page, a zoom per diagram that an edit keeps,
and the anchors moved with the drawing so the editor and the preview still agree.
