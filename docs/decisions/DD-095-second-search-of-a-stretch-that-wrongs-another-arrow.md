# DD-095: A Second Search of the Stretch That Wrongs Another Arrow

**Status**: Current. TODO 1, second attempt,
after DD-074 (the costs of crossings of one's own steps and at heads), DD-091 (the
search's tables per owner), and a first attempt (a pass after the routing that routed
bad pairs again in the other order; not kept).

**Problem**: On 300 random diagrams (`richDiagram`, seeds 1 to 300, default options)
266 pairs of arrows cross each other twice, 306 pieces run close against each other in
opposite directions (closer than 16 px for 40 px or more), and 20 lines step aside; in
the samples 33 pairs cross twice (30 of them among the parts of the drive unit), 5
close runs, no step aside. The search sees a second crossing of the same line as one
more cheap crossing (25 px), so two crossings of one arrow cost 50 px, less than most
ways round. The first attempt routed pairs again after everything was routed, judged
them by the search's own costs (which have the same blind spot), and had to rebuild the
record of all other arrows, which cost time that the count of steps does not see.

**Findings**:
- **When a fault shows.** A pair goes wrong when the later of its two arrows is routed,
  and that is known before the route is recorded: nothing has to be undone.
- **The grid tells quickly where to look.** A route that passes over the line of one
  owner twice, or runs beside the lines of one owner (on a close neighbouring line) for
  40 px or more, may wrong an arrow; most routes do neither (`suspects`). Only for the
  others are the lines compared, against the arrows those owners stand for (an arrow, or
  at most 16 arrows of a trunk), as `tools/readability.mjs` counts (`lineFaults`).
- **A whole second search is too dear.** Searching the arrow once more in its window
  with a higher price for the wronged arrows took as many steps as the first search
  (the arrows that wrong others are the long ones): +20% steps on the seeded diagrams of
  `effort.test.js`, +101% on a hundred steps in four lanes, the 1000-part machine 2.5
  times as long. A search of the stretch alone, with a few grid points on either side,
  takes a few hundred steps and finds most of the same mends.
- **The drive unit is not a fault of order.** Its 30 pairs come from the trunk of a
  kit that runs down the gap between two columns of packed parts on the line where the
  fixed ways into the next column end their stubs, while the arrows into those parts
  then come down the other line of the gap and cross the trunk twice. Both lines cost the
  same, so a tie decided it. Passing straight over such a stub end at a small price
  (15 px) puts the trunk on the near line and the arrows into the parts on the far one:
  no crossing at all. An arrow that climbs there already goes against the flow; asked to
  go round it, the trunk of the second kit made a loop under the parts, six arrows that
  climb more, so climbing over a stub end costs nothing.
- **What else a mend may spoil**, each seen on the random diagrams before it was a rule:
  crossings of arrows of its own steps (+30 in 300 diagrams), climbs, steps aside
  (cascades: one mend moved a kit's trunk into a hook counted 8 times), and crossings at
  arrowheads (seed 152).

**Decision**:
1. **After the first search of an arrow, before it is recorded** (`searchAgain` in the
   new module `routemend.ts`, between `routesearch.ts` and `router.ts`): when the grid
   names suspects and the lines confirm that the route crosses an arrow twice or runs
   close against one in the opposite direction, the stretches of the route over which it
   does so (per owner on the grid, from the first to the last place) are searched again,
   shortest first, at most three, until one is mended.
2. **The second search** (`mendStretch`) runs from the grid point 8 points before the
   stretch to the one 8 after it, starting the way the route goes there and ending going
   on as the route does, within 8 grid lines of that part, with the search's tables of
   DD-091 and one more: per owner, whether it is wronged (the wronged arrows and the
   trunks they share). Crossing a wronged owner costs 250 px more (as much as crossing
   an arrow of one's own steps), running beside one 1 px more per pixel.
3. **The rule for keeping it**: the mended route (the route with the stretch replaced)
   is kept when, judged against the same arrows as the first (those either route may
   wrong), it wrongs fewer: fewer arrows crossed twice plus pieces run against; and is no
   worse in anything else that is counted: no conflict, no more crossings of arrows of
   its own steps, no climb where the first had none, no more steps aside, no more
   crossings at arrowheads (against all routed arrows), and it does not run over itself.
   Otherwise the first route is recorded, as before.
4. **Bounded work**: a second search stops after twice the steps of the first search of
   its arrow, and all second searches of a routing take at most 5% of the steps the first
   searches have taken so far plus 20,000. **Second searches count** in the routing's
   work (`work`, which the retries for labels read, DD-066, and `limits.work` stops at,
   DD-073): they are work, and a drawing must be the same on every machine either way.
5. **Passing over a stub end** of a packed part's fixed way in (`Grid.reservedIn`, beside
   `reserved` of DD-044) costs 15 px, not when climbing.
6. **No conflict for a mend.** A mended route can take a line that a later arrow has no
   other way along (seed 53 with phases and records: a shared segment with the arrow out
   of a packed part, three mends before it). A routing that ends with conflicts is
   therefore done once more without mending, and the one with fewer conflicts is kept;
   both count in `work`. Only up to 1,000,000 steps (`REDO_WORK`): a dense drawing that
   takes more has conflicts of its own density (a hundred steps in four lanes had 9.6
   million steps instead of 6.8 when each of its passes was routed twice).
7. **Steps aside** get no cure of their own: they are few (20 in 300 diagrams, none in
   the samples), of many kinds (most move a crossing 12 px off a stub end, which the
   search pays 300 for), and a cure tried on the way (the points next to a stub end
   counted as the stub end) halved them but made close runs and climbs more in the
   samples. A mend may not add one, and they fell from 20 to 17.

**Results** (seeds 1 to 300; in brackets seeds 301 to 600, which nothing was tuned on):

| Measure | Before | After |
|---------|--------|-------|
| Pairs that cross twice | 266 (184) | 121, −55% (117, −36%) |
| Close runs in opposite directions | 306 (245) | 264, −14% (201, −18%) |
| Steps aside | 20 (22) | 17 (17) |
| Crossings of arrows of one step | 438 | 425 |
| Crossings at heads | 45 | 45 |
| Climbs | 348 | 345 |
| Samples: pairs that cross twice | 33 | 3 (drive unit 30 → 0) |
| Samples: crossings at heads | 9 | 1 (drive unit) |

No measure of any sample is worse; close runs in the samples stay 5 (none of them is
mended). Of the samples only the drive unit and the 1000-part machine draw
differently. The 1000-part machine (no budgets) has 2,689 pairs that cross twice instead
of 13,316, 646 close runs instead of 3,836, and 860 crossings at heads instead of 1,283,
but 18 crossings of arrows of one step instead of 5, 1,030 climbs instead of 957, and 9
steps aside instead of none (most of the climbs and steps aside come with the price of
stub ends, the crossings of one step with the mends, through later arrows).

**Effort**: the counted steps of `effort.test.js` rose by 8.2% on its seeded diagrams
(497,402 → 537,989; one of them is routed again without mending) and by 0.9% on the
samples (510,694 → 515,125). Budgets raised: the seeded diagrams of `effort.test.js`
525,000 → 545,000, the 1000-part machine in `test/heavy/scale.test.js` 5,300,000 →
5,600,000 (5,045,117 → 5,301,195, +5%); a new one holds a hundred steps in four lanes
under 7,000,000 (6,316,891 → 6,760,411, +7%). `richDiagram(1942)` in the screen mode
+1% steps. Wall-clock, medians of five runs interleaved with a build of the commit
before, in two series: a hundred steps in four lanes 3.7 s → 4.1 s
(+12%), the screen mode 1.3 s → 1.3 to 1.4 s (0 to +14%, the steps are the same within
1%), the 1000-part machine 3.9 to 4.2 s → 4.4 to 4.5 s (+8% to +13%).

**Rationale**: The fault is local and is seen at the moment it is made, so it is mended
there, where the record of the other arrows is exactly what the search used; nothing
has to be rebuilt and only the arrows concerned are searched twice. Judging by the
counts the reader stumbles over, rather than by the search's costs, avoids the blind
spot that made the first attempt fall short. A search whose state carries what it has
crossed (another lead) would need a state per owner crossed, and still pays as
much as the first search per arrow; the stretch search pays a small part of that.

**Not done**: arrows routed earlier are never moved, so a fault whose cure is a
different route of the earlier arrow stays (most of the 121 left); a different order of
the routing with both arrows of a pair in view was not tried. Close runs fell less than
pairs: a close run is often wronged by the later arrow at its very start or end, where
the stretch cannot move. The drawings changed: `test/fingerprints.json` and
`test/heavy/fingerprints.json` were written again by `SUIREN_UPDATE_FINGERPRINTS=1`.

**Verification**: tests in `test/routing.test.js` hold the gain on ten seeded diagrams
(112 pairs crossing twice before, 16 after; close runs 32 → 27) and the rule for keeping
a mend (seeds where a mend would add crossings of one's own steps or a step aside);
`test/readability.test.js` holds the samples (pairs 33 → 3, crossings at heads 9 → 1);
seed 53 with phases and records is held clean (the routing again without mending), and
`test/heavy/scale.test.js` the work of the dense diagram (no routing again above
`REDO_WORK`). Each part was taken out once and seen to fail a test: no second search,
the price of a stub end, the price when climbing too, the check at heads, the checks of
crossings of one's own steps, of climbs, and of steps aside, both prices of the wronged,
the check that a route does not run over itself, a single try, the routing again, its
limit.

**Later**: the steps aside are taken out where the track is free, and what was left of
the other kinds is explained in DD-097. The other order of a pair is tried in DD-127.

**Note, 2026-12-27**: the counts of crossings, close runs, and steps aside in
`test/routing.test.js` are ceilings for each seed, not exact numbers: a drawing with fewer of them
is as good a result, and only more of them asks for a reason.

**Note, 2026-12-27**: the routing that point 6 does once more lets the first one stand when `limits.work` runs out
in it. The first one is a complete drawing, and DD-073 (point 3) returns the best drawing so far once one exists.
Until then the diagram was refused at such a limit.
