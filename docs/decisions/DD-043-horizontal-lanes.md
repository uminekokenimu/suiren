# DD-043: Horizontal Lanes

**Decision**: `orientation: "horizontal"` (option, CLI `--horizontal`, or a
`swimlane horizontal` first line) draws lanes as rows with their names in a column at
the left, and the flow runs from left to right. The layout works unchanged in flow space
(where the flow always runs down) with every node's width and height swapped, the lane
height sized for its title lines, and the header band as wide as the widest title; the
result is transposed at the end (`LayoutResult.orientation`, `offsetY`, and `y` and
`height` on each lane). The renderer draws rows, a vertical rule beside each title,
upright fork/join bars, and gaps where arrows cross them. The scroll box (DD-037) keeps
the name column sticky at the left. Vertical stays the default.

**Rationale**: Horizontal swimlanes are what many readers know from BPMN and
presentation slides, and they suit wide screens. Transposing a flow-space layout reuses
every rule (ranks, packing, routing, labels, invariants) instead of a second layout
engine; only the sizes that depend on the direction (node boxes, labels, lane titles)
change.
