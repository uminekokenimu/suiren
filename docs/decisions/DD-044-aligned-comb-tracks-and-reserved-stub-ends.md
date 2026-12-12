# DD-044: Aligned Comb Tracks and Reserved Stub Ends

**Decision**:
- **Aligned comb tracks**: the routing tracks between the columns of a comb group
  (DD-033) are placed in the gaps between its column slots (one slot width per lane,
  DD-040), not between its members' boxes. All comb groups of a lane then put their
  tracks on the same lines, instead of each group adding its own lines a few pixels
  apart.
- **Reserved stub ends**: a packed node's fixed ports (DD-033) end their stubs on known
  grid points. Bending on such a point costs 400 for every arrow that does not belong
  to that node, so a passing trunk does not take the only way out of a part that is
  routed later.

**Rationale**: In the 1000-part machine, 3208 of the grid's 3569 vertical
lines were comb tracks of different groups interleaved a few pixels apart; every
horizontal search stepped over all of them. Aligned, the grid has 813 vertical lines.
Aligning alone let trunks of one group run through the stub ends of the groups below
it, which caused conflicts and extra routing passes; reserving the stub ends removed
them. The layout went from about 15 s to under 5 s (5.1 million search steps instead of
17 million). Diagrams without packed groups are unchanged.
