# DD-019: Merged Entries and Visual Refinements

**Decision**:
- Arrows into the same node of the same kind (all normal, or all loops) may share their final path and entry point, like a join in a flowchart. Following such a path costs half its length, so arrows join early into one trunk; running alongside another arrow without joining is discouraged. A loop never merges with the main flow, so dashed and solid lines never overlap.
- Normal edges pay extra for every pixel they move upward, so forward flow does not climb over the diagram; loops are exempt.
- Labels keep a 3 px margin from lines of other edges.
- Visual style: bends are rounded (6 px), arrowheads have a fixed size (10 x 8 px, independent of stroke width), edges and node outlines are 1.5 px, nodes have 6 px corner radius, label backgrounds are rounded.

**Alternatives considered**:
- One entry port per arrow (previous rule) → Nodes with many incoming arrows (incident "Resolved?") forced arrows onto slanted sides and long detours
- Arc line jumps → Read as knots at normal size (see DD-018)

**Rationale**: Joins reduce the number of lines near busy nodes, and the lighter, rounded style makes dense diagrams calmer to read.
