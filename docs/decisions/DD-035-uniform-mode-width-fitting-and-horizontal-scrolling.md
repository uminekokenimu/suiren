# DD-035: Uniform Mode, Width Fitting, and Horizontal Scrolling

**Decision**:
- `uniform: true` gives every node of a shape family (boxes, decisions, start/end) the same size, every lane the same width, and every row the same height: the diagram reads like a table.
- `maxWidth` (px): when the drawing is wider, the layout retries with narrower wrapping (100, 80, 65, 50 percent, at least 5 em) and the minimum lane padding, and keeps the first result that fits or the narrowest one.
- Horizontal scrolling: `renderMarkdown` wraps each diagram in `<div style="overflow-x: auto">`, so a wide diagram scrolls at full size instead of being shrunk; the browser example scrolls and offers "Fit width" (maxWidth = preview width). The CLI has `--uniform`, `--max-width`, and `--wrap-width`.

**Alternatives considered**:
- Scale the SVG down to fit → Shrinks text below readable size; GitHub already does this to images, which is why `maxWidth` exists for files meant for GitHub
- Sticky lane headers inside a scrolling container → Needs the header as separate markup (two SVGs or HTML); left as a follow-up

**Rationale**: Wide diagrams have two remedies: make them narrower (wrapping, fitting, uniform lanes) or let them scroll where the page allows it. On GitHub only the first works, because Markdown images are scaled to the page width.
