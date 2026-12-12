# DD-020: Node Shapes for Start, End, Parallel Work, Subprocesses, Data, and Documents

**Decision**: Implement the reserved forms as node shapes: `(Name)` start (pill), `((Name))` end (pill with a double outline), `[= Name =]` fork/join bar, `[[ Name ]]` subprocess, `[(Name)]` data store (cylinder), `[/Name/]` document (wavy bottom). A shape written once applies to the node everywhere; two different shapes for one node are a ParseError. Start and end nodes use the new `terminalFill` color.

Fork/join bars get special layout:
- Edges into or out of a bar always move one row down (no same-row handoff, DD-017), so branches hang below the fork and the join sits below the branches.
- A bar stretches across the lanes of its branches, lane by lane from its own lane, and stops before any lane whose cell on the bar's row is taken.
- A bar offers a port straight above or below each connected node, so branches are vertical lines. Bars have no side ports.
- The bar's name is not drawn (it only identifies the bar); it is available as a tooltip.

**Alternatives considered**:
- Circles for start and end (UML style) → Labels such as "内定承諾" would need large circles; pills keep the label readable at node height
- Bars confined to their own lane → Branches in other lanes had to leave sideways and from the top of the bar, which hides the parallel structure

**Rationale**: Start/end make entry and exit points obvious, bars show parallel work the way readers know it from activity diagrams, and the remaining shapes cover the most common flowchart symbols. The forms were reserved from the start, so no existing diagram changes meaning.
