# DD-001: Zero Dependencies

**Decision**: No external npm packages.

**Alternatives considered**:
- D3.js for SVG generation → Overkill, adds ~30KB min+gzip
- Dagre/ELK for layout → No swimlane constraint support; post-processing to fit lanes adds more complexity than custom layout
- PEG.js/Nearley for parsing → Regex sufficient for current syntax

**Rationale**: Simpler maintenance, smaller bundle, no supply chain risk. Every feature needed can be implemented in reasonable code volume.

**Scope** (clarified 2026-10-01): the rule applies to runtime `dependencies`. Development tooling in `devDependencies` (compiler, linters, test helpers) is allowed when it clearly pays off; today only TypeScript is used.
