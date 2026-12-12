# DD-038: Packed Groups Side by Side

**Decision**: Option `packedGroups: "side"` (default `"stack"`). When a packed group
(DD-033) would take rows that only other packed groups of its lane use, it takes the next
free position to their right instead of moving below them. Each position is as wide as
its widest group, with a gap of two comb widths between positions; the lane grows to fit
them all. Groups that will share their lane (same lane, same predecessors) get fewer
columns each, so that the lane's block of groups is about as wide as it is tall. Steps
that are not packed still need the whole lane row. Gutter tracks run between every
column of the lane's groups.

**Rationale**: A 1000-part assembly stacked its kits into one very tall lane (6650 px);
side by side it is about half as tall (3650 px) and twice as wide, which suits screens
and the sticky scroll box (DD-037) better. It stays opt-in: on small diagrams other
chains usually set the height, and stacked groups read top to bottom like the rest of
the flow.
