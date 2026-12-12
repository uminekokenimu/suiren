# DD-018: Crossing Gaps, Dashed Loops, and Protected Label Runs

**Decision**:
- Where a horizontal segment crosses a vertical segment of another edge, the horizontal line is interrupted by a 10 px gap, so the vertical line visibly passes over it and a crossing is never mistaken for a junction. (A first version drew a small arc; with the vertical line running through the arc it read as a knot, so it was replaced.)
- Loop edges (DD-014) are drawn dashed (`stroke-dasharray="6 4"`, class `suiren-edge-loop`), so return flows stand apart from the main flow. CSS can restyle them.
- Normal edges strongly avoid leaving a node upward or entering from below; loop edges are exempt.
- The first run of a labeled edge, where its label is placed, costs as much to cross as the point next to an arrowhead, so labels such as "Yes"/"No" stay readable. When a label still cannot avoid every line, the position covering the fewest lines is chosen.

**Rationale**: These were the remaining sources of confusion in complex diagrams: ambiguous crossings, loops that look like the main flow, branches leaving a decision against the flow, and labels sitting on other lines.
