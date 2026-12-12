# DD-030: Fork/Join Bars Reach Every Branch

**Decision**: After ranks are assigned, a fork/join bar that shares its row with a node in a lane it spans (its branches' lanes) is moved one row down, and ranks are assigned again, until no bar is blocked (at most 8 rounds). Arrows into a join bar never merge into a shared entry; each branch arrives on its own.

**Alternatives considered**:
- Reserve the bar's whole row for it and push other nodes down → Breaks the straight flow of the other lanes
- Stop the bar short (before) → The branch beyond the blocked lane had to bend around

**Rationale**: A bar means "these start (or must finish) together"; it has to touch every branch, and each branch should arrive separately.
