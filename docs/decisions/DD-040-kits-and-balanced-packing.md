# DD-040: Kits and Balanced Packing

**Decision**:
- **Kits**: a join bar with four or more plain arrows in gathers parts (a kit). Steps
  whose only successor is a kit are packed as a group even when there are only two or
  three of them, and a single one feeds the kit with its own arrow. The kit does not
  stretch over these steps' lanes (DD-023), so it never blocks other lanes' rows.
- **Balanced stacking**: when several packed groups of one lane become ready together
  (same lane, same predecessors) and stack, each grid is made wider in proportion, so
  the lane's block of groups is about as wide as it is tall and each group's rows sit
  next to the kit it feeds. All comb groups of a lane share one column width, so their
  columns line up and share routing tracks.
- **Side by side** (DD-038) tiles such groups in about a square instead of one long row.

**Rationale**: In a real build (parts machined in house, sheet metal, and purchased parts into a
kit per sub-assembly), every kit spanned three or four lanes and took a row of its own in
all of them, and the parts' small groups stacked into a diagram 30 000 px tall. Now the
1000-part machine is about 10 000 px square, and a lane with a single group is unchanged.
