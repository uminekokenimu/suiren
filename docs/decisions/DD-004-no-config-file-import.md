# DD-004: No Config File Import

**Decision**: Each DSL file must be self-contained.

**Alternatives considered**:
- `@import "lanes.def"` directive
- JavaScript API for pre-defining lanes

**Rationale**: "One file = one diagram" keeps things simple and Git-friendly. Users who need reuse can handle it at the JavaScript level (template literals, variables) outside the DSL.
