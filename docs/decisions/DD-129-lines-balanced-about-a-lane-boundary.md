# DD-129: Lines Balanced About a Lane's Boundary

**Status**: Rules 1 and 2 current. How they are carried out was replaced before its release by
[DD-136](DD-136-lines-slid-not-routed-again.md): the finished lines slide, nothing is routed again,
and the files and the test named under Implementation and in the sections added later are gone.

**Question**: In the gap between two lanes the tracks stand evenly about the boundary, 12 px
apart, but lines often stood on the track nearest to the boxes of one lane while the tracks
at the boundary were free: the drawing looked pushed to one side. Can the lines stand
balanced about the boundary, with no lane, row, or box moved and nothing else worse?

**Finding**: The search minimizes length, and every track toward the boundary costs a line
that turns back into its own lane 24 px. So such a line hugs the boxes by design. A price
inside the search would have to outweigh length, and then buys bends and detours as well.
The choice of the track is therefore made apart from the search of the way: the route is
found as before, and before it is recorded its runs along the boundary take a better track
of the same gap, if everything else the search counts comes out no higher.

**Decision**:
1. **A line whose two ends lie on one side** of a boundary stays on that side, on the free
   track nearest to the boundary.
2. **Lines that join the two sides** go to the side with fewer of them over their stretch
   (made longer by the arrows that will share the line). One line more stands on the side
   where more of its steps lie: a trunk of three steps of one lane stands in that lane.
3. **Never further** from the boundary than the search put the line, only on tracks that
   exist, only runs that no other arrow shares yet (those that share later follow), and
   only where bends, crossings, close runs, and the ways out of other steps cost no more
   (`routeExtras`).
4. **With the finished drawing in view.** An arrow that moves can stand in the way of a
   later one. So the pass that the layout chose is routed once more at the same spacing,
   in the same order, and a line takes a track only where it meets the lines that the
   later arrows had before no more often than it did.
5. **Kept only when nothing is worse**: size, conflicts, penalty of the labels, labels
   beside their line, twins, labels far from their step, crossings, close runs in any
   direction, the six faults of DD-127, lines on the side where neither end lies, the
   length over which joining lines stand uneven, the farthest line, and the distances of all
   lines together. Where it is worse, a half of the arrows that moved is tried, then the
   other on top of it, and so on in smaller parts.
6. **Bounded work**: at most 6 routings, which start only while they fit into 300,000
   steps of the search (DD-066). They count in `work`, not as passes. Of the layouts tried
   for a width (DD-035) or for the overview (DD-126) only the one that is drawn is routed again.

**Results** (the build before against this one; sizes, lanes, and boxes are the same in all):

| | 900 rich seeds | 400 small seeds | 42 samples |
|---|---|---|---|
| Drawings changed | 469 | 148 | 22 |
| Lines beside the boxes with a nearer track free | 937 → 487 | 140 → 33 | 42 → 26 |
| Distance of all lines from their boundary | 166,441 → 137,627 | 13,878 → 9,738 | 8,175 → 7,035 |
| Flow with joining lines uneven by two or more | 35,072 → 26,301 px | 1,020 → 678 px | 63 → 63 px |
| Lines where neither end lies | 191 → 183 | 8 → 7 | 2 → 2 |
| Pairs that cross twice | 232 → 232 | 18 → 17 | 2 → 2 |
| Crossings | 18,005 → 17,975 | 1,178 → 1,178 | 3,028 → 3,028 |
| Close runs | 2,168 → 2,155 | 312 → 303 | 9 → 9 |
| Overlaps | 0 → 0 | 0 → 0 | 0 → 0 |
| Length of all lines | +0.17% | +0.36% | +0.11% |

In no single drawing is any count of `tools/readability.mjs`, the crossings, the close
runs, the lines on the wrong side, the farthest line, or the uneven length worse. Only the
length grows (rule 1 is bought with it), and in 8 drawings the first row: a line that
moved away left a track free that another one could not take without a crossing. The
samples in horizontal lanes and in the overview and screen modes give the same picture.

**Cost**: the counted steps rise by 47% on the 900 seeds (CPU about 40%, some 35 ms a
diagram), and by 87% on the samples: 578,000 steps, of which the drive unit takes 246,000
for a try that is not kept. Diagrams of more than 300,000 steps a pass are drawn as before,
the 1000-part machine among them.

**Limits**: the drive unit and the emergency department keep their drawing, since each
balanced routing found was worse in something. Lines that share a trunk move only with its
first arrow.

**Alternatives considered**:
- The choice made in the first routing, with nothing known of later arrows → lines on the
  wrong side 29 → 35 on seeds 1 to 150, and later arrows lost their track
- One routing again, all or nothing → 34 of 78 refused on the same seeds; one try with
  rule 4 leaves 101 lines beside the boxes there, six tries 81
- A pass that moves the lines of the finished drawing → not needed
- 600,000 steps instead of 300,000 → the same 81 lines, and 246,000 steps more for the
  drive unit
- Dividing the free width evenly → lines of one lane's own flow in the lane beside

**Implementation**: `routebalance.ts` (`balancedTracks`, `routeExtras`,
`boundaryFaults`), `RouterInput.balance`, `Track.boundary` set by `placeTracks`;
`balanced` and `noWorse` in `rerouting.ts`, where `rerouted` (DD-127) moved from
`layout.ts` with it. Tests in `test/balance.test.js`; budgets raised in
`test/effort.test.js`; fingerprints written again.

**Added on 2026-12-25: a routing again repeats no search whose answer is known**

**Question**: The routings again took 47% more steps on the 900 seeds and 87% more on the
samples. Can it be known beforehand that one cannot be kept, or changes nothing?

**Finding**: Not of a whole routing: why one is refused (a close run, uneven sides) shows
only in its finished lines, and the refusals differ from try to try. But it can be known of
nearly every single search in it. A search gives what it gave when it starts and ends at the
same ports for the same price, on the same trees, and finds the same at every grid point
that it looks at.

**Decision**: A routing leaves for the next one, for each arrow, its ports, the points that
its search expanded, its route, and its steps (`routereplay.ts`). The next one marks where
its routes come to differ, and takes a known search over when nothing it looked at is
marked. It follows all the routings made before it from the same positions, also those of
DD-127, whose moved arrows count as changed from the start. The bounds (600,000 and 300,000
steps, 12 and 6 tries) are held against the steps with the known searches counted in
(`fullWork`), so the same routings are tried and the drawings are the same byte for byte;
`work`, and the limit of DD-073, count what is searched. Routings of more than 600,000
steps leave nothing (nobody follows them, and their grids are large). A routing that is
refused for its lines places no labels any more.

**Results**: 42 samples, 900 rich and 400 small seeds, and 300 more under a width, in the
overview mode, and in the screen mode with horizontal lanes: no byte differs.

| Steps of the search | Before DD-129 | DD-129 | Now | Extra, now to then |
|---|---|---|---|---|
| 900 rich seeds | 78,451,995 | 115,422,543 | 89,482,203 | 30% |
| 400 small seeds | 2,416,387 | 3,738,832 | 2,840,665 | 32% |
| 42 samples | 667,556 | 1,245,859 | 971,346 | 53% |
| The samples without the drive unit | 421,551 | 754,019 | 488,296 | 20% |

CPU on seeds 1 to 200, against the build before DD-129: +48% then, +30% now (a busy
machine). The fan-in test's first diagram took twice as long because it is routed again
thirteen times (eight of them for DD-127) and each of these also placed its labels: 795,450
steps then, 386,122 now, 510,767 before DD-129, and its time is again within a tenth of what
it was before DD-129. A third of that time is the first use of the code in the process.

**Limit**: the drive unit. Its first balanced arrow belongs to a kit's trunk, so that 211 of
its 267 searches have another tree to join, and nine tenths of their steps do end in another
route: 237,045 of 245,835 steps are searched for a try that is refused at the end, for 368 px
of uneven sides, which cannot be told from a part of the lines.

**Alternatives considered**:
- Follow the chosen pass only, not every routing before → 53% to 63% on the samples, 30% to
  47% on the rich seeds
- Every point one line around a changed one counts as changed → half a percent more steps;
  the marks follow what a search reads there
- End a try as soon as it cannot be kept → its moved arrows are needed for the next, smaller
  try, and only crossings grow with every line; uneven sides and distances do not
- Take over the state of the grid up to the first moved arrow → a part of the above only

**Added on 2026-12-25: a track that a later line has left**

**Finding**: In the drawings where "lines beside the boxes with a nearer track free" got
worse, no crossing was in the way, as the text above has it. The line that stays keeps clear
of the places that later arrows had before (rule 4), and one of those arrows moves away
afterwards, in the same routing. In 2 of them a line shares its run with the first arrow of
its trunk, which had this reason. Seven were found again (the count above says eight):

| Drawing | The line that stays | What had been on its track |
|---|---|---|
| assembly | 加工指示 to フレーム, シャフト, カバー (one trunk) | the trunk into the kit, now on the other side |
| rich 161 | the loop of Good 3 | an arrow that joins the lanes, now at the lane beside |
| rich 162 | Part 162-2 to Dry 2 | an arrow to Done 2, now on the other side |
| rich 188 | Bolt 188-7 to Dry 7 | the arrow from Check, now on the other side |
| rich 204 | two arrows of one trunk, which stand with its first | an arrow from C#, now on the other side |
| rich 757 | two parts to Pack items | the arrow to Audit 1, now on the other side |
| rich 849 | Bolt 849-2 to 洗浄 2 | a trunk from lane 5, now at the lane beside |

**Decision**: When a routing with balanced lines is kept, the pass is routed again with the
lines as they now stand, without the arrows whose moves were refused, while something still
moves and the bounds allow it. It is kept by the same rule.

**Results**: 31 drawings change (26 of 900 rich seeds, 3 of 400 small ones, 2 samples), each
no worse in anything counted; lines beside the boxes with a nearer track free 474 → 449 in
all of them, the distance of all lines 154,400 → 153,380, length +0.01%. Steps +0.9% on the
rich seeds, +1.8% on the samples. Four of the seven are mended. Left: 162, where the move
makes a crossing of two arrows of one step; 204, whose trunk's first arrow has no free track;
and 849, which has had its six tries.

**Added on 2026-12-25: a bound**

[DD-131](DD-131-a-bound-on-routing-again.md) has the account of the routings again of this
decision and DD-127, and bounds them together: at most as many steps as the passes took, or
20,000. The pairs that cross twice come first, so the balance gets what they leave: of the
lines beside the boxes with a nearer track free on the 900 rich seeds (833 without any routing
again) 502 are left, 364 without the bound.
