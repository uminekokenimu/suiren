# DD-026: Ink Style — Meaning Without Color

**Status**: Current, except that `CLASSIC_COLORS` and `CLASSIC_DARK_COLORS` were removed: the
options `colors` and `darkColors` give the earlier look (DD-134).

**Decision**: The default look is "ink on paper" and carries no meaning in hue:
- Start and end nodes are solid ink pills with paper-colored text; the end node has a paper ring inside (like a target). They are the only filled shapes, so the ends of a flow stand out in grayscale.
- Outlined nodes (steps, decisions, subprocesses, data stores, documents) have a dark outline and a flat hard shadow offset 3 px down and right (`shadow` color; `"none"` turns it off). Decisions are told apart by their diamond shape alone, no longer by a yellow fill.
- Lanes have no background bands. Each lane title sits on a thick rule that stops short of the lane's sides, and lanes are separated by fine dashed lines; there is no outer frame.
- Edge labels are small outlined tags (rounded ends), so they read as annotations, not as steps.
- Linked nodes (DD-024) carry a small circular badge with an outward arrow on their upper right outline, in addition to the underline and link color.
- New color keys `terminalText` and `shadow`. `CLASSIC_COLORS` and `CLASSIC_DARK_COLORS` keep the previous colored look (with `shadow: "none"`).

**Alternatives considered**:
- Keep colored fills and add patterns → Patterns get noisy at 30 nodes; shape already distinguishes every node type
- Rounded, soft shadows (blur filters) → Filters render differently across viewers and blur in print; a flat offset copy is exact, prints well, and stays string-only
- Lane background bands → Needed only to tell lanes apart; the title rules and dashed separators do that without filled areas

**Rationale**: The look is less orthodox and does not rely on color. Every distinction now survives grayscale printing, photocopies, and color-vision deficiencies: shape tells the node type, fill (dark vs light) tells start/end, dashes tell loops, badges tell links. Contrast rules (WCAG 2.1) still hold and are tested for all five presets, including `terminalText` on `terminalFill`.
