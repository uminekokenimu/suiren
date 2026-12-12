# DD-017: Same-Row Handoffs and Roomier Defaults

**Decision**: A step in the same lane goes one row down, but a handoff to another lane stays on the predecessor's row and is drawn as a straight horizontal arrow (if that cell is taken, the node moves down as before, DD-009). The previous behavior is available as `staircase: true`. Default spacing grows: row height 100 (was 80), lane padding 50 (was 40), routing tracks 12 px apart and at least 12 px from nodes (were 10).

**Alternatives considered**:
- Keep the staircase → In the business samples almost every cross-lane arrow had two bends, and diagrams were roughly twice as tall
- Compact rows afterwards (move nodes up when possible) → More code, and still produces bent handoff arrows

**Rationale**: In swimlane practice a handoff between departments is read left to right at the same moment in time. Straight handoffs remove most bends, halve the height of typical diagrams, and free room that the larger spacing then uses to separate lines.
