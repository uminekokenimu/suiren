# DD-007: Stage-Based Layout Over Graph Layout Libraries

**Decision**: Implement simplified Sugiyama-style stage-based layout instead of using Dagre/ELK.

**Alternatives considered**:
- Dagre → Outputs general graph layout without swimlane awareness; requires post-processing to force nodes into lanes, which defeats the purpose
- ELK → Same issue, plus larger bundle and WASM dependency

**Rationale**: Swimlane constraint (each node must stay within its lane) is the core requirement. A simple rank-assignment algorithm that respects lane boundaries is both easier to implement and produces better results than adapting a general-purpose layout engine.
