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

**Note** (2026-12-27): the room where it was missing. Placement makes the room at a step with a record beside it
as at any other step, along the lane and across to another lane, but not for an arrow that leaves the step on the
side of its record: that one goes around the record, and its label is not on a straight line. An arrow with a head
at both ends gets 10 px for each (`labelRoom(extent, bothEnds)`), so 20 px of its line are bare as well. A step in
a grid of equal steps never has a label on an arrow: such a step stands outside the grid (DD-033). Counted as
before, the texts that hide their line are 0 instead of 1 in the samples and 0 instead of 2 with the lanes of
every sample horizontal; in the seeded diagrams 1 to 300 of `richDiagram` they are 1 instead of 32, and 9 instead
of 73 with horizontal lanes, in no drawing more than before. 43 and 66 of those drawings changed their size, all
but two of each larger: each has such an arrow, whose gap grew by what the label lacked, and in a crowded one the
lines then run another way. The ten that are left stand at a fork/join bar that
reaches over from another lane, for which no room is made. The line between a step and its record still gets no
room for a label of its own: a long one there is laid out again with more room everywhere (DD-029).

**Note** (2026-12-27): what a drawing pays for that room. The room is made where the label is, and it is all
that the drawing pays, with two exceptions that were measured on the seeded diagrams. Where the rows are even
(`evenRows`, which screen mode sets), a gap cannot grow alone: the 10 px for the second head of one arrow make
every row 10 px higher, 60 px in a drawing of seven rows and 270 px in one of twenty-eight. That is the price of
even rows, as it was for the label itself (DD-063). And where another arrow's line crosses the room, the label
has no clear place on it; the drawing was then made again with more room everywhere, 38 % larger in one seeded
drawing for the 10 px of one head. A long label no longer asks for that on the room made for its two lines
([DD-156](DD-156-a-long-label-on-two-lines.md), item 7); a label of one line still does, as every label without a
clear place does (DD-066).
