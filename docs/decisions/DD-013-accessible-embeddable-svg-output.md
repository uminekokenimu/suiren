# DD-013: Accessible, Embeddable SVG Output

**Decision**:
- The root `<svg>` has `role="img"` and `aria-labelledby` pointing to a `<title>` (default "Swimlane diagram") and a `<desc>` (default: a generated summary of lanes, steps, and connections).
- Element IDs are prefixed per diagram. The default prefix is a hash of the layout, so different diagrams inlined in one HTML page do not share IDs; `idPrefix` overrides it.
- Elements carry `suiren-*` classes (`suiren-diagram`, `suiren-lane`, `suiren-lane-header`, `suiren-lane-title`, `suiren-separator`, `suiren-node`, `suiren-decision`, `suiren-node-label`, `suiren-edge`, `suiren-edge-label-bg`, `suiren-edge-label`). Presentation attributes stay in place, so the SVG looks the same without CSS and CSS can override it.

**Alternatives considered**:
- Random ID prefixes → Output would not be deterministic, which breaks snapshot tests and Git diffs
- A `<style>` block inside the SVG → Styles would leak into the host page when inlined (DD-021 later adds one for `theme: "auto"`, with every selector scoped to the diagram's ID so nothing leaks)

**Rationale**: Screen readers announce the diagram meaningfully, multiple diagrams can share a page, and output stays byte-for-byte reproducible.
