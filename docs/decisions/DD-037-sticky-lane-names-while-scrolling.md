# DD-037: Sticky Lane Names While Scrolling

**Decision**: The renderer can draw a diagram in two parts (`part: "header"` for the lane
name band, `part: "body"` for the rest, same geometry). `renderScrollable` and
`scrollableHtml` put both in a scroll box (`<div class="suiren-scroll">`, `max-height`
80vh by default) with the header in a `position: sticky` row as wide as the diagram, so
the lane names stay at the top while scrolling down and move with the lanes while
scrolling sideways. `renderMarkdown` (inline HTML) uses it for every block. The header
part is `aria-hidden`; the body keeps the title, description, and every node and edge.

**Rationale**: Tall diagrams lost their lane names after the first screen. A single SVG
cannot pin part of itself without script, and script is not allowed in most Markdown
renderers; two SVGs with plain CSS work in any page that accepts HTML. Image-only
platforms (GitHub Markdown) cannot do this; they keep the plain SVG (DD-035).
