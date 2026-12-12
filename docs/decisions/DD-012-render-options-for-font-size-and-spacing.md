# DD-012: Render Options for Font Size and Spacing

**Decision**: `render(source, options)` accepts `fontSize`, `lanePadding`, and `rowHeight` (layout) plus `fontFamily`, `title`, `description`, and `idPrefix` (output). The same options can be passed to `layout()` and `renderLayout()` separately.

- All node, header, and diamond sizes scale with `fontSize` (defaults are tuned for 14 px); edge labels use `fontSize - 2`.
- `LayoutResult` carries the resolved `fontSize`, `labelFontSize`, and `headerHeight`, so the renderer never re-derives layout sizes.
- `lanePadding` and `rowHeight` below the minimum needed for routing are raised silently; non-positive or non-finite values throw `RangeError`.
- Routing may still grow the spacing beyond the given values when edges would otherwise share segments (DD-010).

**Alternatives considered**:
- Expose every internal constant (node height, padding, track pitch) → Large, fragile API surface
- Colors and themes first → Font size and spacing came first; CSS classes (DD-013) already allow restyling

**Rationale**: Font size is the option users need most for readability, and spacing is the main lever for dense diagrams. Deriving everything from a few inputs keeps diagrams proportional.
