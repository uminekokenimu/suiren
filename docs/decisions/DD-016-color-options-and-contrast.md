# DD-016: Color Options and Contrast

**Decision**: `colors` (a partial `ColorTheme`) sets any of the eleven colors the renderer uses: lane fills (alternating), header fill and header text, separators, node and decision fills, node stroke, edge stroke (also the arrowhead), text, and label background. Missing entries fall back to `DEFAULT_COLORS`; `MONOCHROME_COLORS` is provided for printing. Values are any CSS color and are XML-escaped. Lane titles have their own `headerText` color, because a dark header band needs light titles; when only `text` is given, titles follow it.

**Contrast review**: the default palette was checked against WCAG 2.1. Text reaches at least 4.5:1 on every background it appears on (lane titles on the header, node and label text on nodes, decisions, and labels), and node and edge strokes reach at least 3:1 against the lane backgrounds (non-text contrast, SC 1.4.11). Lane separators are decorative and exempt. A unit test enforces these ratios for both presets.

**Alternatives considered**:
- Named theme strings (`theme: "dark"`) → Hides the actual colors and needs a growing list of presets; a plain object is explicit and composable
- CSS only (DD-013 classes) → Works for inline SVG, but not for SVG files opened on their own or converted to images

**Rationale**: Organizations need diagrams in their own colors and in print-friendly black and white, without giving up readable defaults.
