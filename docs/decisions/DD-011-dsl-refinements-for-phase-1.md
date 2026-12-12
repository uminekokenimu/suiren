# DD-011: DSL Refinements for Phase 1

**Decision** (defaults, 2026-10-01):
1. Chained connections `A: X --> B: Y --> C: Z` are supported; each arrow may carry its own label.
2. Inline comments start at `#` preceded by whitespace and followed by whitespace or the line end; a line starting with `#` is a comment.
3. Lane aliases stay ASCII identifiers.
4. A line `LANE: Node` declares a node without edges.
5. If any reference uses `<Name>`, the node is a decision node.
6. Identical connections (same source, target, and label) are kept once.
7. Node names that consist entirely of a reserved form (`(Start)`, `((End))`, `[= Fork =]`, `[[ Name ]]`, `[(Name)]`, `[/Name/]`) are rejected. (Superseded by DD-020, which implements these forms.)

**Alternatives considered**:
- Remove the chained example from the docs → The chain form is shorter and was already promised in `docs/DSL.md`
- Treat every `#` as a comment start → Breaks names such as `Item #1` or `C#`
- Allow CJK aliases → Aliases are short technical handles; ASCII keeps the parser simple and avoids full-width/half-width confusion
- Error on a decision/plain mismatch → Annoying for the common case of writing `<...>` only once

**Rationale**: The parser now accepts everything the documentation shows, rejects what it reserves, and resolves ambiguous cases in the way that loses the least information. Errors carry a column so editors can point at the problem.
