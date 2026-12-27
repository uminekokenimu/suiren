# DD-003: No Jump/GOTO Syntax

**Decision**: Do not support jump or GOTO constructs in DSL.

**Alternatives considered**:
- Named anchors with jump targets
- Page connectors (numbered circles)

**Rationale**: Jumps encourage spaghetti processes (same problem as GOTO in code). The tool intentionally constrains users toward structured process design. When a diagram is too complex, the correct solution is subprocess decomposition, which is supported via reserved `[[ Name ]]` syntax.

**Note, 2026-12-27**: `[[ Name ]]` is no longer only reserved: it is a drawn shape, a subprocess ([DD-020](DD-020-node-shapes-for-start-end-parallel-work-subprocesses-data-an.md)).
