# DD-036: Arrows May Cross Other Steps' Fork/Join Bars

**Decision**: Bars are thin, so an arrow may pass straight through a bar that is not its own, vertically, at a cost of 150 (less than a long detour), with no bends or horizontal runs inside it. The renderer splits the bar into pieces with a gap at each crossing, so the line shows through, like the crossing gaps on lines (DD-018).

**Rationale**: Before, such an arrow went all the way around the bar's end (the last known layout limit). The gap makes it clear the arrow passes by and does not join the bar.
