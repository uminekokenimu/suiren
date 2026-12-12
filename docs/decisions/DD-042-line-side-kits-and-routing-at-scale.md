# DD-042: Line-Side Kits and Routing at Scale

**Decision**:
- **Line-side kits**: a join bar that gathers four or more plain arrows and whose only
  step after it is in its own lane (parts delivered to the cell or station that uses
  them) is ranked as late as possible: right above that step, instead of as soon as its
  parts are ready. Kits for later steps then no longer take the rows that earlier steps
  need, so a station line reads one station after another, each with its kit just
  before it.
- **Conflict cost grows with the drawing**: a conflict (a shared stretch or touching
  bends) costs at least twice the drawing's width plus height. Before, a conflict cost a
  fixed 10 000, so on drawings larger than that every long but clean route looked like
  a conflict and was searched again in a wider window and then the whole grid.
- **Kits merge**: every arrow into a kit (a join bar with four or more arrows in and one
  out) merges into one trunk, whichever lane it comes from (otherwise only arrows from
  the same lane merge into a join, DD-033). A kit has only a few ports; with one trunk
  per source lane they ran out and caused conflicts, and later arrows can now join the
  trunk already routed (DD-039) instead of searching across the drawing.
- **Grid building by box**: each node marks the grid points and segments it covers,
  found by binary search, instead of testing every grid point against every node.

**Rationale**: The realistic 1000-part machine (DD-040, now with cells, a main line, a
tool crib, and inspection) took more than six minutes for 1000 BOM lines, in three
routing passes because of conflicts at the kits; it now takes about 15 s in one pass. A corridor-band search (a coarse route on blocks, then a fine search
only along it) was tried and dropped: it saved under 10 %, because the long routes that
cost most cross busy areas where the coarse estimate misjudges.
