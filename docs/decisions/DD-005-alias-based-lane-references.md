# DD-005: Alias-Based Lane References

**Decision**: Lanes are defined with short aliases and referenced by alias in flow lines.

**Alternatives considered**:
- Full display name everywhere → Verbose, repetitive, error-prone
- Implicit lane creation from flow lines → Ambiguous, no control over lane ordering

**Rationale**: Aliases reduce repetition and typos. Explicit lane definitions give users control over lane display order. The `=` syntax is simple to parse.
