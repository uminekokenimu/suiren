# DD-009: Lane-Aware Rank Assignment

**Decision**: A node's rank is the maximum rank of its predecessors plus one. If another node of the same lane already holds that rank, the rank is increased until the lane+rank cell is free.

**Alternatives considered**:
- Stack nodes that share a lane and rank inside the row → Rows get variable height and edges between stacked nodes become hard to route
- Allow overlapping cells → Nodes are drawn on top of each other

**Rationale**: Every node gets its own cell, so node positions follow directly from (lane, rank) and the layout stays simple. The cost is extra rows in diagrams with many parallel branches in one lane. A consequence used by the router: an edge always points to a strictly higher rank.

**Note, 2026-12-27**: a handoff to another lane stays on the same row, so an edge no longer always points to a strictly higher rank ([DD-017](DD-017-same-row-handoffs-and-roomier-defaults.md)).
