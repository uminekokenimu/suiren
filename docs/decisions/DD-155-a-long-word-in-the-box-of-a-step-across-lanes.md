# DD-155: A Long Word in the Box of a Step Across Lanes

**Status**: Current (2026-12-27)

**Context**: A word up to twice as wide as a line keeps a line of its own, and the step
grows with it (DD-034). The box of a step across vertical lanes does not grow with its
name: it is as wide as its lanes make it, and only the width at which the name wraps
follows the box (DD-124). So a file name, a path or the name of a service that was wider
than the box ran out of it on both sides, and at the outer lanes out of the drawing.

**Decision**: **In such a box a word stays whole while it fits inside the box, and is
broken only when it is wider than the box.** A word that fits inside the box was never
the fault, also where it reaches into the padding, and breaking it makes a name harder
to read.

- It is broken as an ordinary step breaks a word of more than twice its line: anywhere
  that the rules for the starts and ends of lines allow (DD-119), a run of kanji after an
  even number of them first. It is broken into lines of the name's usual width, the box
  less its padding, and into parts that are about even. The words beside it stay whole.
- Inside the box is the box's width; for a subprocess the room between its inner sides;
  beside the step's number what the number leaves. A word that is wider by half a pixel
  or less still fits: widths are rounded to pixels.
- Where the lanes of the step are not neighbours, the name wraps in each box at that
  box's width, and so a word is broken in each by itself. It may stay whole in a wide one.
- Nothing else changes: a step in one lane, a step beside horizontal lanes, uniform
  sizes, and `wrapWidth: 0` have boxes that grow with the name. The width that the step
  adds beside its outer lanes' lines is that of its name wrapped as usual (DD-124).

**Alternatives considered**:
- A box that grows with the word → its lanes would have to grow, or the box would end
  between two lanes; DD-124 keeps a long name from widening the lanes
- Breaking first at `_`, `.` or `/` → better to read, but a rule for all names, and
  ordinary steps would have to follow it
- Smaller letters for such a name → the only text of its size in the drawing

**Implementation**: `wrapText` in `src/wrap.ts` takes the width up to which a word stays
whole (`wordEm`), and `nodeLines` in `src/metrics.ts` gives it for a name that wraps in
such a box. Tests in `test/spanwords.test.js`.
