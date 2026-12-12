# DD-114: A Printed Scroll Box Shows the Whole Diagram

**Status**: Current. Extends DD-037 (sticky lane names while scrolling). Found by a
review: `order-to-cash` in a scroll box, printed to
PDF in Chromium, stopped at its third lane.

**Problem**: The box of `renderScrollable` (also the inline HTML of `renderMarkdown`,
the plugins, the browser example, and the VS Code previews) sets `overflow: auto` and a
`max-height` inline. Printed, it stays a scrolling box: only the part in view reaches
the page, and a page author cannot undo inline styles without `!important`.

**Decision**:

1. A printed box shows the whole diagram: it does not scroll and has no height limit;
   the lane names stand once above the drawing (beside it with horizontal lanes), not
   stuck over it; the title stays above them.
2. A diagram wider than the page is scaled down to the page's width, keeping its
   proportions; one narrower keeps its size. With horizontal lanes the column of names
   and the drawing are two pictures side by side: they share the width in the proportion
   of their own widths, written into the rule when the box is made, so they scale alike
   and their rows stay level.
3. The rules travel with the box: a `<style>` with one `@media print` block, on one line
   right after the box opens (so a blank line never ends it in Markdown). Every selector
   begins with the box's ID, `[id="<body ID>-box"]` (an attribute selector, since an ID
   may begin with a digit), so nothing else on the page is reached; the ID is made of the
   body's, which has safe characters only. The box gets that `id`.
4. Not possible with CSS alone: repeating the lane names on every page (a tall diagram
   runs on over pages, and one SVG may be broken between rows by the browser), and
   choosing a scale that fits a tall diagram on one page. A page whose own rules size the
   box with `!important` and a more specific selector (the VS Code preview fills its
   panel that way) keeps them; VS Code's webviews cannot be printed anyway.

**Consequences**: The HTML of a box has an `id` and a `<style>`; tests that read its
first tag allow the `id`. `tools/visual-print.mjs` prints boxes of both orientations,
with and without a title, and a small one, in Chromium under print media, and checks
that nothing is hidden or off the page, the proportions, the places of the names (also with the page scrolled into the drawing, down for names above it and sideways for names beside it, the only scrolling of a printed page, where a sticky header would follow the window), and
that the page's own elements keep their styles. The PDF export (`npm run pdf`) draws the
plain SVG on a page of its size and had no such fault.
