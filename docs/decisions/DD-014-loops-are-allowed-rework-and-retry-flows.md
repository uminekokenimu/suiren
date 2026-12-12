# DD-014: Loops Are Allowed (Rework and Retry Flows)

**Decision**: Cycles in the flow are drawn instead of rejected. A depth-first search from the entry nodes (nodes without incoming edges, then any remaining node, both in source order) marks every edge that closes a loop as a back edge. The search runs twice, following edges in source order and in reverse; the result with fewer back edges wins, then the one with the shorter remaining flow, then source order. Back edges are marked `loop: true` and drawn dashed (DD-018). Ranks are assigned on the graph without back edges; the router then draws back edges like any other edge, usually upward. A self-loop leaves the node on the right and re-enters from the top.

**Supersedes**: the Phase 1 rule "circular reference → LayoutError" (docs/SPEC.md risk table).

**Alternatives considered**:
- Keep rejecting cycles → Four of five realistic business samples (purchase approval, incident reopen, offer negotiation, document resubmission) failed; rework loops are standard in BPMN and swimlane practice
- Require an explicit "back" marker on loop edges → Extra syntax for something the layout can infer

**Rationale**: A loop back to an earlier step is not a GOTO (DD-003): it returns to a step that is already part of the structure. Choosing back edges by source order means the order in which a user writes the main flow decides what points down, which is predictable.
