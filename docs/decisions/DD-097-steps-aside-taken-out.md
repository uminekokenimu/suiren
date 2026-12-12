# DD-097: What Was Left of Lines That Cross Twice: Steps Aside Taken Out, the Rest Explained

**Status**: Current. TODO 1 after DD-095: the four
kinds that row 38 named, one at a time, each cure kept or dropped on its own. The bar for
each: its kind falls by a third of what was left, on seeds 1
to 300 and on seeds 601 to 900 (which nothing was tuned on; 301 to 600 given too), no
measure of any sample worse, and all cures together at most 10% more counted work and
wall-clock than the build before them.

**Before** (the build before them, `richDiagram(seed)`, default options):

| Seeds | Pairs crossing twice | Close runs in opposite directions | Steps aside |
|-------|----------------------|-----------------------------------|-------------|
| 1–300 | 121 | 264 | 17 |
| 301–600 | 117 | 201 | 17 |
| 601–900 | 145 | 331 | 26 |
| Samples | 3 | 5 | 0 |

**Findings and decisions, kind by kind**:

1. **Pairs that cross twice whose cure is another route of the earlier arrow** (not
   kept). Of the 121 left on seeds 1 to 300, none is a pair of two arrows that share
   nothing with others: in 100 both arrows go into a step with other arrows or leave
   one with more than three (they run in merges and bundles, whose trees later arrows
   join), in 21 one of them does. Moving the earlier arrow means moving its tree, the
   part of the first attempt that cost too much. Longer stretches for the
   second search of DD-095 do not reach the bar either: 8 grid points more on either
   side and 12 grid lines around, 116 and 124 (seeds 1–300, 601–900); 30 points and 16
   lines with five tries, 115 and 130. The bar was 80 and 96.
2. **Close runs made at the very start or end of the later arrow** (not kept). The 5 of
   the samples (`hiring` 3, `agent-sales` 1, `billing` 1) are two arrows on neighbouring
   tracks of one corridor, 12 px apart, each right after or before a stub. Three of the
   four second searches find the same route again. The fourth (`hiring`) takes both
   close runs out but climbs, and the rule of DD-095 rejects it. A higher price per
   pixel beside a wronged arrow in the second search (4 and 10 px instead of 1) leaves
   the samples at 5 and brings close runs to 239 and 235 (seeds 1–300), 269 and 257
   (601–900), while pairs that cross twice rise to 144 and 154. The bar was 176 and 221,
   or the samples at 3.
3. **Steps aside** (kept). Most move a crossing 12 px off where the other arrow leaves
   its step, a place the search prices at 300 px. After an arrow is routed and mended,
   a piece across, a piece along, and a piece back onto the same line, which goes on
   the same way, become one piece along that line when no other arrow runs there
   (`straightenAsides` in `routemend.ts`, at most four in a route). The straight route
   is kept when it has fewer steps aside, wrongs no more arrows (as DD-095 counts),
   crosses no more arrows of its own steps, and crosses no more at arrowheads. It needs
   no search. Steps aside: 17 → 6 (seeds 1–300), 17 → 4 (301–600), 26 → 5 (601–900);
   samples 0 → 0. Nothing else rose: close runs 264 → 262, 201 → 200, 331 → 330; climbs
   345 → 342; one label more at a twin exit on seeds 301–600 (104 → 105).
4. **What rose on the 1000-part machine with DD-095** (explained; the cure of the first
   part not kept). Crossings of arrows of one step (5 → 18) are among the arrows into one
   kit: a mend of a kit's arrow changes the tree that the later arrows into the kit join,
   and they then cross their own siblings, which is free in the search, since arrows that
   merge are no foes of each other. Without mends in merge groups of more than 16 arrows
   these crossings fall back to 5, but pairs that cross twice rise from 2,689 to 13,246
   and crossings at heads from 860 to 1,240. The climbs (957 → 1,030) and the steps
   aside (0 → 9) come from the price of a stub end (DD-095), not from the mends (without
   that price: 956 and 6). They are in the trunk of the picking order's bundle, which
   runs to hundreds of parts, so one hook counts once for each arrow on it. Letting the
   bundle pass the stub ends of its own targets made 15 steps aside, and was dropped.
   Straightening does not reach them: the steps aside of a trunk belong to the arrow
   that laid it, which had other arrows on its straight track.

**Effort**: no search; counted work on the seeded diagrams of `effort.test.js` 537,989 →
537,949, on the samples the same (515,125), a hundred steps in four lanes 6,760,411 →
6,543,665, the screen mode and the 1000-part machine the same. Wall-clock against the
build before them, medians of five runs interleaved: −5%, −4%, +1%. No budget was raised.

**Verification**: `test/routing.test.js` holds the steps aside of seven seeded diagrams
(15 before, 2 after), and the four checks of the rule on four seeds where each one makes
the difference (424: another arrow on the straight track; 118: an arrow of the same
step; 536: an arrow crossed twice; 512: a crossing at a head). Each was seen failing with
its part taken out. Parts that no seed of 900 could tell from their absence were removed:
a check for climbs, one for points passed by other arrows on the straight track, the
width of a step aside before the count, and a check that the route does not run over
itself. The drawings of samples do not change; the fingerprints of random diagrams were
written again.
