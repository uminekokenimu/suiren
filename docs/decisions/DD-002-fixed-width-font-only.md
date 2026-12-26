# DD-002: Fixed-Width Font Only

**Status**: Superseded by DD-029 (per-character widths); the 1:2 rule lived on as `getTextUnits()` until DD-134 removed it, and lives on in the monospace mode.

**Decision**: Assume fixed-width font (Noto Sans Mono CJK JP) with 1:2 half-width to full-width ratio.

**Alternatives considered**:
- Canvas.measureText() in browser, opentype.js in Node.js → Environment-specific code paths, complex
- Character count with rough estimate → Inaccurate for proportional fonts

**Rationale**: Fixed-width assumption eliminates text measurement complexity entirely. Character count × constant gives exact width. CJK support is guaranteed by the 1:2 ratio.
