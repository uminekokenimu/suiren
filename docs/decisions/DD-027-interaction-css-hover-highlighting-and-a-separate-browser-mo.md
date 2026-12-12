# DD-027: Interaction — CSS Hover Highlighting and a Separate Browser Module

**Decision**:
- Every node is wrapped in `<g class="suiren-node-group" data-key="nK" data-id="ALIAS:Name">` and every edge in `<g class="suiren-edge-group" data-from="nK" data-to="nM">`, always.
- `interactive: true` adds a `<style>` scoped to the diagram's ID: pointing at or focusing a node thickens its arrows (3 px) and fades all other arrows; pointing at an arrow thickens it. Nodes get `tabindex="0"` (linked nodes are focusable through their `<a>`), and each arrow gets an invisible 12 px wide hit stroke. It uses CSS `:has()` with one rule pair per node, so it works in a standalone SVG file without scripts. Emphasis uses line weight and opacity only (DD-026).
- `suiren/interactive` exports `attachInteractions(root, { onNodeClick, onEdgeClick })`, which reports clicks (and Enter/Space on focused nodes) with node ID, lane, name, link, and element; it returns a function that removes the listeners. It is the only module that uses DOM APIs and is never imported by the core.

**Alternatives considered**:
- Highlight with JavaScript only → Would not work in SVG files opened directly or embedded with `<object>`
- Generic CSS rules without per-node rules → CSS cannot match an edge's `data-from` against the hovered node's key; per-node rules are a few hundred bytes per node and only added when asked
- Color highlights → Against DD-026

**Rationale**: Readers of large process maps want to trace one step's inputs and outputs; hover highlighting answers that without changing the layout. Pages that embed diagrams (editors, documentation sites) need click events with stable node IDs.
