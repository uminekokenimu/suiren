# DD-136: Even Lines by Sliding the Finished Lines

**Status**: Current. It takes the place of [DD-131](DD-131-a-bound-on-routing-again.md) and of the
way in which [DD-129](DD-129-lines-balanced-about-a-lane-boundary.md) was carried out (its rules 1 and 2
stand), and it takes back [DD-127](DD-127-two-arrows-in-the-other-order.md). All of that was never released.

**Question**: A layout routed its arrows, and then up to eighteen times again: for pairs of arrows
that cross each other twice, in the other order (DD-127), and for lines balanced about the
boundary between two lanes (DD-129). That took four modules of 865 lines and, on the samples, 1.7
times the search of one routing. DD-129 set aside a pass that moves the lines of the finished
drawing as not needed. What does such a pass give?

**Finding**: Better evenness than routing again, with no search at all. Routing again was refused
as a whole when one line got worse; a slide is judged stretch by stretch, and moves a trunk with
all its branches. What it cannot do is take away a crossing.

**Decision**:
1. **The slide.** Every stretch along the flow that stands on a track between two lanes goes,
   with all arrows that share it, to the best track of the same gap by the rules of DD-129: a
   lane's own line next to the boundary on its side, lines that join the two lanes half on each
   side. Never farther from the boundary, nearest stretches first, until nothing moves.
2. **Only where the way is free**: no line, no step and no arrowhead on the track or in the
   strip between, no new run close beside another line. So it adds no crossing.
3. **A label keeps its place on its line.** It moves with the stretch, a little along it if need
   be; else it is placed again among the others, as near to its line and to its step as it was;
   else the stretch stays. It leaves its line for a spot beside it only where the line changes
   sides and the label comes nearer to its step.
4. **Room for a lane's own line**: a line that joins the two lanes and holds the track it wants
   goes to the same track on the other side, where that is as even.
5. **Once, for the layout that is drawn**, with no setting. The size and all boxes stay.
6. **Nothing is routed again.** The other order leaves the code too: it needs routing again,
   and none of the samples has a pair more without it.

**Results** (the build with routing again > one routing alone > with the slide; `richDiagram` seeds
1 to 100, `hubDiagram` 1 to 40):

| | 42 samples | 100 rich | 40 hubs |
|---|---|---|---|
| Lines pushed against a box, the track at the boundary free | 24 > 41 > 4 | 66 > 85 > 28 | 152 > 165 > 24 |
| Flow with joining lines uneven by two or more, px | 63 > 63 > 63 | 5,054 > 6,632 > 3,370 | 10,135 > 11,083 > 5,499 |
| Distance of all lines from their boundary, px | 7,275 > 8,163 > 4,755 | 21,372 > 23,060 > 18,008 | 53,094 > 54,310 > 40,198 |
| Crossings | 3,029 > 3,029 > 3,029 | 2,413 > 2,458 > 2,458 | 5,922 > 6,022 > 6,022 |
| Pairs that cross twice | 3 > 3 > 3 | 47 > 59 > 59 | 187 > 226 > 226 |
| Close runs | 9 > 9 > 9 | 315 > 312 > 309 | 263 > 246 > 240 |
| Search steps | 873,893 > 513,991 > 513,991 | 6,886,374 > 4,212,857 > 4,212,857 | 3,176,625 > 1,633,823 > 1,633,823 |
| Time, ms | 835 > 399 > 403 | 4,269 > 2,429 > 2,455 | 3,130 > 1,256 > 1,294 |

In no single drawing of these sets, nor of 250 more (150 rich, 30 each in the screen and overview
modes, 40 in horizontal lanes), has the slide more crossings, pairs that cross twice, or close
runs than the routing it starts from, and `checkLayout` finds nothing in any.

**What is lost**: the pairs that cross twice in dense diagrams, 47 to 59 and 187 to 226, and
with them 1.9% and 1.7% more crossings. None of the 42 samples differs in either.

**Limits**:
- Where a label has no other place, its line stays: one line in the emergency department, a few
  in the hubs.
- The counts of lines about a boundary look 80 px far; a line beside a step's port there is
  no track of the gap and does not move.
- The time grows with the lines of a gap: 0.2 of 5.4 seconds for the 1000-part machine.

**Alternatives considered**:
- Lines in a gap inside a lane (between the columns of a grid of steps) and at the outer edges,
  slid to the free track nearest to the middle by the same rule → lines close to a box with room on
  the other side 105 > 107 in the samples, 128 > 120, and 412 > 415: no gain, and four drawings
  got larger. Those gaps need a rule of their own.
- All labels placed again after the slide, and the whole slide dropped when that is worse → labels
  left lines they stood on, and one label decided over all lines of a drawing
- Joining lines make room without a look at the evenness over the whole gap → the hubs 5,701 px
  uneven instead of 5,499
- The other order kept beside the slide → most of the four modules, for the pairs above

**Implementation**: `slide` in `routeslide.ts`, called by `even` in `labelling.ts` when the layout asks for
the drawing it chose (DD-142); `labelsAfterSlide` in `labels.ts`. Gone: `routeorder.ts`, `rerouting.ts`,
`routebalance.ts`, `routereplay.ts`, and the inputs `moves`, `balance`, and `watch` of the router. Tests
in `test/slide.test.js`, the counts in `test/lines.js`.
