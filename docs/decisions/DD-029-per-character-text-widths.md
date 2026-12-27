# DD-029: Per-Character Text Widths

**See also**: bold CJK characters keep their width, DD-118.

**Decision**: `getTextEm(text, { bold, monospace })` estimates widths in em. Full-width characters and East Asian "ambiguous" characters that Japanese fonts draw one em wide (arrows, circled numbers, "※", box drawing, Greek, Cyrillic) count 1 em. Printable ASCII uses Helvetica/Arial advance widths plus a 10% margin (so "W" counts 0.94 em and "i" 0.22 em before the margin); other characters count 0.65 em. Bold text (lane titles) is 10% wider. The layout measures node text, lane titles, and edge labels this way, rounds widths up to even pixels (centers stay whole, routes stay exactly orthogonal), and sizes decisions so the text box fits between the slanted sides (w / W + h / H ≤ 1). `textMetrics: "monospace"` (0.6 em per half-width character) is chosen automatically when `fontFamily` names a monospace font. Layouts where a label had to cover a node or another edge's line count as worse, so the layout retries with more room.

**Alternatives considered**:
- Keep 1:2 units → 1.43 em per CJK character and 0.71 em per Latin letter wasted space, while edge labels at 0.6 em overflowed for wide letters
- Measure with a font engine or canvas → Environment-specific and against the zero-dependency rule

**Rationale**: The visual check (DD-025) measured the real text: every font tried (Liberation Sans as Arial, DejaVu Sans, IPA P Gothic, Noto Sans CJK JP) fits all samples and the stress sample `examples/stress/text-widths.swim`, and diagrams became 5 to 16 percent narrower.

**Note, 2026-12-27**: Greek and Cyrillic no longer count 1 em, and the single 0.65 em for other characters no longer holds: widths go by script ([DD-067](DD-067-text-widths-by-script.md)).
