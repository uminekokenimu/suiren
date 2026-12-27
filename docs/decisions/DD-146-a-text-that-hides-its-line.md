# DD-146: A Text That Hides Its Line

**Status**: Current. It adds a measure to [DD-137](DD-137-the-measures-of-a-drawing.md). The room that keeps most texts
from hiding their line, with its results and the ways not taken, is item 6 of
[DD-063](DD-063-room-for-labels-on-straight-arrows.md).

**Question**: A text on a short straight arrow can cover nearly all of its line. The reader then sees two
steps and a word between them, and no arrow. When is a line hidden, and how much does it weigh?

**Decision**:
1. **A text hides its line where less than 20 px of the arrow's whole line are bare**, neither under the text
   nor under an arrowhead. 20 px is two arrowheads. The evaluation gives the bare px of each arrow
   with a text on its line (`textBare`) and the number of texts that hide theirs (`textsHideLine`).
2. **The whole line counts**, not the straight stretch under the text alone. A line that comes out from under
   the text, turns a corner, and goes on in plain sight is seen; counted by the stretch, 5 of 9 texts found in
   the samples were of that kind.
3. **It is a fault, and the least of them**: in the order it stands after a label on another arrow's line and
   before the corners. A text on another arrow says something false; this one hides something true.
4. **The room of placement follows from the measure.** Beside a text on a straight arrow it leaves the 20 px and
   10 px for the head (`labelRoom` in `src/labelsizes.ts`; DD-063, item 6).

**What follows**: Counted this way, the texts in the samples that hid their line before that room had 10 to 12 px
bare; the next one had 24, so any limit from 13 to 24 finds the same ones. In crowded diagrams a wider gap can
change which of several rounds is kept, and so rows and lines too: of the seeded diagrams 1 to 300, the room
changed 45, 30 of them by gaps alone; pairs of arrows that cross twice went from 121 to 126.

**Limits**:
- The head of a thick line is 13 px long and counts as 10, as every head does.
- A text beside its line is not looked at: it covers nothing.
- Where placement makes no room, or too little (DD-063), the text still counts as hiding its line.

**Alternatives considered**:
- A share of the line instead of px → a long text on a long line leaves a small share and yet enough to see

**Implementation**: `bareLine`, `HEAD_LENGTH`, and `LEAST_BARE` in `src/evaluation.ts`; the fields in
`src/forms.ts`; `labelRoom` in `src/labelsizes.ts`. Tests in
`test/evaluation.test.js` and `test/layout.test.js`.

**Note** (2026-12-27): `bareLine` and `LEAST_BARE` stand in `test/evaluation.js`
([DD-147](DD-147-measured-and-checked-beside-the-product.md)). `HEAD_LENGTH` is defined in
`src/labelsizes.ts`, and the evaluation and the renderer use it
([DD-151](DD-151-a-shared-number-is-defined-once.md)).
