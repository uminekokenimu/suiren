# DD-154: Room Only Where Lines Are Missing

**Status**: Current. It adds to the rounds of [DD-113](DD-113-what-the-fresh-seeds-of-2026-12-07-showed.md) and
[DD-143](DD-143-the-integrating-part.md).

**Question**: While arrows conflict, the layout is made again with more room, up to seven times, each time 16 px
more on both sides of every lane and 24 px more between the rows. One step that sends to fifty, each with a step
after it, is 101 steps in two lanes: it took 41 million steps of the search and came out 784 x 24,450 px, with 25
conflicts left. What did the room not resolve, and how does the growing end?

**What the conflicts are**: too few lines. The fifty steps stand one below the other and the fifty after them below
those, so in the middle 49 arrows have to pass one place side by side, where 17 lines run. Each round adds
about five lines down the flow there. The room between the rows adds lines across the flow, of which there were enough
from the beginning: it makes the drawing taller and the grid of the search larger, and resolves nothing. Many lanes
in one row are the same thing turned: they lack lines across the flow, and wider lanes do not help.

**Decision**:
1. **The lines that are missing are counted before the search** (`linesMissing` in `src/routing.ts`). At every
   place, the arrows that have to pass it, however they run, are held against the lines that no step stands on
   there; arrows that might share a stretch count as one. A request that lacks a line cannot come out without a conflict.
2. **Rounds that lack lines are passed over** when at least three follow each other (`MIN_ROUNDS_PASSED_OVER`): the
   next one drawn is the first that may come out clean. If it does, it is the drawing that the rounds one by one
   would have ended with, for less work. If it leaves a label without a place, the rounds passed over are drawn too,
   since the work spent decides whether a label gets another round (DD-066).
3. **Where no round comes out clean, room is added where lines are missing and nowhere else**
   (`roomWhereMissing` in `src/integrating.ts`): beside the steps, between the rows, or both, as much as gives 1.1
   lines for each arrow that has to pass, then 1.25, then 1.5. The first drawing without a conflict is kept.
4. **No drawing gets more conflicts by this.** If none of the three is clean, the rounds passed over are drawn after
   all, and a drawing of point 3 is taken only where it has fewer conflicts than the best of them.

A drawing that came out without a conflict before stays as it was, its size too. Only drawings with conflicts change.

| Diagram | Before | After |
|---|---|---|
| fan of 30 (61 steps) | 592 x 10,370, 6.0 million steps of the search | the same drawing, the same work |
| fan of 40 (81 steps) | 720 x 17,650, 15.4 million | the same drawing, 4.4 million |
| fan of 50 (101 steps) | 784 x 24,450, 41.3 million, 25 conflicts | 912 x 10,050, 12.3 million, none |
| 80 lanes, an arrow from each to another | 31,360 x 538, 42.1 million, 7,240 conflicts | 16,000 x 730, 5.5 million, none |
| 49 loops, one in the other, in one lane | 200 x 10,050, 31.9 million, 23,128 conflicts | 776 x 10,050, 4.3 million, none |

**Limits**:
- The fans of 30 and 40 keep their height: their drawings have no conflict, and are not made again for their size.
- The count finds places that lack lines; a request that lacks none can still end with conflicts, and then the
  rounds run as before.
- A drawing made narrower to fit `maxWidth` gets the rounds as before: room beside its steps is what it has to save.
- With `limits.work`, passing over rounds spends the work on later ones first. Where the limit ends one of those, the
  best drawing so far can be an earlier one than the rounds one by one would have reached.

**Alternatives considered**:
- Ending the growing at the first round that gains nothing → the fan of 40 has 6,653 conflicts, then 6,857, and none
  in the sixth round: it would keep the first drawing, with all its conflicts
- A limit of work by default → a drawing with more conflicts than today's for a shorter time (DD-073)
- Room where lines are missing from the first round on → smaller drawings, but others than today's where today's has no
  conflict

**Implementation**: `linesMissing` in `src/routing.ts`, `roomier` in `src/placement.ts`, `bestOfRounds`,
`roundsInVain`, and `roomWhereMissing` in `src/integrating.ts`. Tests in `test/layoutfaults.test.js` and
`test/heavy/growth.test.js`.
