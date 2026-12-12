# DD-008: 3-Segment Arrow Routing

**Status**: Superseded by DD-010.

**Decision**: All cross-lane arrows follow a fixed horizontal → vertical → horizontal pattern.

**Alternatives considered**:
- Straight lines → Cross through other nodes
- A*/Dijkstra pathfinding → Complex, overkill for MVP
- Orthogonal routing libraries → Additional dependency

**Rationale**: 3-segment routing covers the vast majority of swimlane diagram cases cleanly. It is trivial to implement and produces readable diagrams. Can be upgraded later if needed.
