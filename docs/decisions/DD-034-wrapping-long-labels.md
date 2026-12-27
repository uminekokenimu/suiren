# DD-034: Wrapping Long Labels

**See also**: kinsoku and numbers, DD-119 (after DD-064).

**Decision**: Node text wraps at 12 em by default (`wrapWidth` in px; 0 turns it off) into balanced lines: Latin, Greek, and Cyrillic between words, CJK between characters with basic Japanese kinsoku (no line starts with closing punctuation, small kana, or "ー"; none ends with an opening bracket). Decisions try line widths of 100, 85, 70, and 55 percent and keep the smallest diamond that stays at least 1.6 times wider than tall. Lane titles wrap at 1.25 times the width and make the header taller. Rows grow individually: only a row with a taller node gets taller. Wrapped text is drawn with one `<tspan>` per line and carries the full label as a `<title>`.

**Alternatives considered**:
- Truncate with an ellipsis → Hides content; the full text is the point of a process diagram
- Uniformly taller rows → One long label would stretch the whole diagram
- A word-segmentation library for Japanese → Against the zero-dependency rule; character breaks with kinsoku read well enough in labels

**Rationale**: English labels made boxes and lanes extremely wide (procure-to-pay was 2258 px); with wrapping it is 1920 px, and diagrams no longer grow sideways with every long name.

**Note, 2026-12-27**: in the box of a step across lanes, which does not grow with its name, a word stays
whole up to one line and not two ([DD-155](DD-155-a-long-word-in-the-box-of-a-step-across-lanes.md)).
