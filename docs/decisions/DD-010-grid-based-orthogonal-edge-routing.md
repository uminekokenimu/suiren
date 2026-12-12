# DD-010: Grid-Based Orthogonal Edge Routing

**Decision**: Route every edge with an A* search on a sparse orthogonal grid, in a dedicated module (`src/router.ts`). Supersedes DD-008.

- **Grid lines**: vertical tracks in the gutters at every lane boundary, horizontal tracks in the corridors above, between, and below the rows, plus lines through every node port. Tracks never sit on a lane separator line.
- **Ports**: each node has several ports per side (center and offsets). Every port is used by at most one edge, so arrows never share an end point. Decision nodes take ports on the diamond outline.
- **Hard constraint**: routes never enter a node (with a small clearance).
- **Costs**: length, bends, crossings, off-center ports, leaving upward or entering from below, using an outer track instead of a central one, and ending right next to another edge's collinear run.
- **Conflicts**: sharing a segment or touching another edge's bend costs so much that it only happens when no alternative exists. If any conflict remains, the layout grows lane padding and row height and routes again (at most four attempts, stopping when more room does not help).
- **Order**: edges are routed shortest first, then in input order, so results are deterministic.
- **Geometry ownership**: the layout sizes decision nodes to the full diamond, places edge label boxes (on the first long enough segment that overlaps no node, label, or other edge), and computes the drawing area from all geometry. The renderer only draws.

**Alternatives considered**:
- Keep 3-segment routing with local fixes (separate margins for backward edges, collision checks on horizontal segments) → Each fix covers one case; overlapping parallel edges remain
- Route backward edges around the outside of the diagram → Long detours, all backward edges compete for the same margin
- External routing libraries (libavoid, ELK) → Violate the zero-dependency rule

**Rationale**: The stage-based layout guarantees free space between lanes and between rows. Searching that space with a grid router removes whole classes of defects at once: edges through nodes, edges on top of each other, labels outside the drawing, and arrowheads inside diamonds. A sparse grid keeps the search cheap (an 80-node, 118-edge diagram lays out in well under a second).
