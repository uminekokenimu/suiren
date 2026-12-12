# DD-006: `<...>` for Decision Nodes

**Decision**: Wrap node name in `<...>` to indicate diamond (decision) shape.

**Alternatives considered**:
- `{diamond}` suffix → Verbose
- `?` suffix → Conflicts with normal question text
- Indent-based branching → Complicates parser significantly

**Rationale**: `<...>` is visually suggestive of a diamond, concise, unambiguous, and easy to parse with regex. Same-name nodes merge naturally, so branching and merging require no special syntax.
