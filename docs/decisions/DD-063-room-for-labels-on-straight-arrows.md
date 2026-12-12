# DD-063: Room for the Labels of Straight Arrows; a Free Spot for the Rest

**Status**: Current. Replaces, for the labels of straight arrows, the stepwise retry
of DD-029, and gives the label rules of DD-015 and DD-062 a last resort.

**Problem** (DD-058, findings 2 and 5): two steps with nothing between them, one below
the other in a lane or side by side on a row, are joined by one straight line, and
the label has to sit on that line. When the gap was shorter than the label, the
layout was laid out again with every lane 32 px wider and every row 24 px taller, up
to five times; a label that needed more ended up over the two steps. With horizontal
lanes a label lies along the flow, so thirty characters were enough to exceed it; so
were doubled text widths or a large font. 43 of 9,000 random layouts under mixed
options had a label over a step, and each retry was a full routing pass that made the
whole drawing larger for the sake of one gap.

**Decision** (`withLabelRoom()`, in `placement.ts` since DD-071):
1. **The gap is made as long as the label needs, before routing.** For every labeled
   arrow between two steps of one lane with no step of that lane between them, the
   gap below the upper one grows by what is missing (`rowGapAfter`); for two steps on
   one row with no step between them, both their lanes widen by what is missing
   (`laneExtra`), so that the steps, which stay in the middle of their lanes, move
   apart. What a label needs is `labelRun()` in `labels.ts`: its extent along the line
   and the gaps to both ends.
2. **Where rows must stay the same distance apart** (even rows, uniform mode), the row
   height grows by the largest missing amount instead.
3. **Labels stay out of the band with the lane names**: a loop at the first row could
   put its label there, and with horizontal lanes even outside the drawing.
4. **A label that fits nowhere on or beside its line takes the nearest free spot
   around it** (`freeSpot()` in `labels.ts`), instead of the middle of its longest
   stretch, whatever lies there. The spots are a grid of 8 px steps up to 160 px
   around the place the label would have had, tried nearest to the line first; free
   means clear of steps, labels, the lane names, and the label's own line, and of
   other lines when such a spot exists. This is the case of a loop from a step to
   itself beside other arrows, of a labeled arrow that leaves a fork/join bar and
   bends, and of a hook too short to carry anything. A label a little away from its
   line still reads; one over a step hides the step's name.
5. **Rather a spot of its own close by than across another arrow.** Before a label is
   laid across another arrow's line (the last choice that keeps it on its own), a
   free spot within 40 px of its line is taken when no other line is as near to it:
   a label lying across an arrow reads as that arrow's.

Result on 5,000 fresh seeds (30,000 layouts, 2,000 of the seeds never seen while the
rules were made): no layout with a label over a step, over another label, or outside
the drawing, where the 18,000 layouts of the first 3,000 seeds had 44; what is left
are 17 layouts with a shared stub (DD-061), 3 of them under the usual options. Two
samples change and become smaller, because room is added where the label is and not
everywhere (`stress/text-widths` 1360 × 1000 instead of 1440 × 1192,
`stress/narrow-letters` 630 × 558 instead of 630 × 798).

**What is left**: with horizontal lanes a label lies along the flow, and beside a loop
from a step to itself it lies across whatever leaves the step toward the next lane.
Up to sixteen characters it fits; a longer one (`完了するまで繰り返す`) moves above the
step when that spot is its own, and still lies across the other arrow in 11 of 360
small diagrams tried (three shapes of step, nine labels, five surroundings, both
orientations). Room before the step, as for straight arrows, would cure it at the
price of a gap as long as the label in front of every such loop; no sample has a
labeled loop of this kind, so it waits for a real one.

**Alternatives considered**:
- More retries, or larger steps → every retry is a routing pass and widens every lane
  and row; the drawing grows everywhere for one label
- Putting a label that does not fit beside its line, above the two steps → far from
  its line, and beside it is where a label reads as another arrow's (DD-048)
- Breaking a long label into two lines → labels are single tags (DD-026); a second
  line would double the room they take across every line they sit on
- The free spot before a spot that covers another line, always → in dense drawings
  the nearest free spot is often right beside a third arrow, where the label reads as
  that arrow's; of eleven such labels in 800 random layouts, seven moved and two made
  their drawing wider. Only a spot that is plainly the label's own is taken

**Rationale**: Whether a label fits on a straight arrow is known before anything is
routed: both steps, the lanes, and the rows are fixed. Computing the room removes the
fault and the retries at once, and puts the extra space where it is used. For the
labels that cannot be planned for (they depend on how the arrow was routed), the last
resort decides: it used to be a fixed place, and is now a search for a free one.
