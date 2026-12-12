# DD-003: No Jump/GOTO Syntax

**Decision**: Do not support jump or GOTO constructs in DSL.

**Alternatives considered**:
- Named anchors with jump targets
- Page connectors (numbered circles)

**Rationale**: Jumps encourage spaghetti processes (same problem as GOTO in code). The tool intentionally constrains users toward structured process design. When a diagram is too complex, the correct solution is subprocess decomposition, which is supported via reserved `[[ Name ]]` syntax.
