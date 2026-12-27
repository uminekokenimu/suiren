# DD-091: A Faster Routing Pass That Draws the Same

**Status**: Current. After DD-066 (retries bounded by counted work) and DD-071
(the router in three modules). The goal: the same drawings, sooner (every drawing
byte for byte).

**Problem**: Retries and width fits are bounded (DD-066); what was left is one pass of
the router. On a dense diagram 95% of a layout is the router's search, a hundred steps
in four lanes (`richDiagram(45, { nodes: 105, lanes: 4 })`) took 4.4 to 4.7 s,
`richDiagram(1942)` in the screen mode 1.7 to 1.9 s (seven passes), and the 1000-part
machine 5.2 to 6.4 s.

**The rule**: no route may change, and neither may the count of the search's steps,
since the retries read it (`LABEL_RETRY_WORK`, DD-066) and `limits.work` stops at it
(DD-073): a search that looked at fewer states could draw differently through a retry
taken or not. So every step below does the same work in less time: the same states are
expanded in the same order, with the same costs to the last bit (sums are added in the
order they were).

## The profile (before)

Measured on four cores (noisy: medians of 5 runs, 3 for the machine;
`node --cpu-prof` and counters that were taken out again).

| | dense 45 | 1942 screen | machine | samples (41) |
|---|---|---|---|---|
| Time of the layout | 4.66 s | 1.87 s | 5.93 s | 0.84 s |
| Passes, steps of the search | 2, 6,316,891 | 7, 2,331,186 | 1, 5,045,117 | 48, 511,611 |
| Router / of it in searches | 4.97 / 4.85 s | 2.25 / 2.17 s | 6.63 / 4.30 s | 0.84 / 0.58 s |
| Searches near / wider / whole grid | 434 / 9 / 20 | 343 / 0 / 7 | 2,121 / 0 / 0 | 1,200 / 1 / 15 |
| Steps near / wider / whole grid | 4.14M / 0.53M / 1.65M | 1.94M / 0 / 0.39M | 5.05M / 0 / 0 | 0.51M / 1k / 3k |
| Entries pushed; stale pops | 7.86M; 7% | 2.81M; 9% | 5.56M; 8% | 0.66M; 7% |
| Heuristic: calls × targets each | 7.86M × 12.8 | 2.81M × 13 | 5.60M × 5.3 | 0.68M × 12.6 |

Self time: in the dense diagram `searchRoute` 51%, `pointCost` 13%, `proximityCost`
10% (an array `[j - 1, j + 1]` per call), the heuristic 6.5%; in the machine the search
28%, `sharedTrees` 15% (a copy of every bundle's and merge's tree into a new map per
arrow: 4.1 million entries, and for each point of a merge's tree a loop over all
bundles), `pointCost` 7%, the queue 7%, `anchorPort` 4% (a box built for every node,
1,100 of them, at each of 31,656 calls), `trunkOwner` 3% (a template string per shared
element), `growTree` 2%. Every `foe()` and `kin()` asked compared merge groups and
bundles as strings, several times per step. Grid building, the order of the arrows,
and the tracks of a wider gutter cost little (the second pass of the dense diagram has
89 × 494 grid lines instead of 83 × 372, and its steps grow with them).

## What was done, each step measured

Times are medians of interleaved runs of the builds before and after (the machine was
busy; another round gave 4.44 → 3.29 s, 1.74 → 1.13 s, 5.25 → 3.29 s, 0.75 → 0.61 s).
The steps of the search are the same in every build.

| Step | dense 45 | 1942 screen | machine | samples |
|---|---|---|---|---|
| Before | 4,666 ms | 1,869 ms | 5,927 ms | 840 ms |
| 1. The inner loop | 3,457 | 1,371 | 5,174 | 718 |
| 2. The queue | 3,518 | 1,383 | 4,579 | 707 |
| 3. Ports, trees, trunks | 3,505 | 1,353 | 3,370 | 635 |
| 4. Moves per point | 3,478 | 1,335 | 3,431 | 702 |
| In all | **−25%** | **−29%** | **−42%** | −16% |

1. **The inner loop** (`routesearch.ts`). (a) Who another arrow is to the arrow being
   searched is a table per search, by owner number plus one (`relations()`: 1 for a
   foe, filled once per owner instead of comparing strings at every look; whether a foe
   is kin is asked on its first crossing and kept). (b) Running close beside another
   line reads two bits per grid line, computed with the grid (`Grid.closeX`, `closeY`,
   `closeLines()`), instead of building an array and measuring two distances per move.
   (c) The heuristic depends on the point alone, so it is kept per point and search
   (stamped with the search's generation): computed 2.07 million times instead of 7.86
   million in the dense diagram, 1.47 instead of 5.60 in the machine. (d) The points
   where a search may finish carry the search's generation, so most steps ask no map.
   (e) The part of a bend's cost that does not depend on the way out is computed once
   for both turns of a step (`turnCost`).
2. **The queue** keeps each entry's f beside its number in the heap, so that sifting
   reads no other array. No two entries tie in both f and number, so the order in
   which entries leave does not depend on the heap's layout: any correct heap gives the
   same search. Machine −11%, the others within the noise.
3. **Ports, trees, and trunks** (`router.ts`, `routegrid.ts`). Where a port meets the
   grid depends on the port and the grid only, so a routing finds it once per port
   (`anchorPort(..., reaches)`; the stub's test against the nodes uses boxes made once
   per list of nodes): 3,784 times instead of 31,656 in the machine, 3,680 instead of
   11,918 in the dense diagram. The part of a tree an arrow may use is a list of the
   points it keeps, not a new map; the bundles that pass a point twice or more are
   counted per point as the trees grow (`Routing.bundleTrunks`), so "on another
   bundle's trunk" is one look instead of a loop over all bundles. The owner of a trunk
   is found once per route, not once per element (the hint of TODO 1). Machine −26%.
4. **Moves per point**: the grid gives each point a bit for each direction a route may
   move on (`Grid.moves`: a free point, a segment no node blocks), read once per step
   instead of three arrays per move. The check against moving sideways in a bar was
   kept out: a bar's box blocks every horizontal segment that touches a point inside
   it, so it never applied (`test/routerdata.test.js` holds the moves to the full rule,
   bar included). Two to five percent in single comparisons; within the noise here.

**Proof that nothing changed**: 530 layouts compared with the build before, byte for
byte in the SVG and equal in passes and steps of the search: every sample (the
1000-part machine among them), seeds 1 to 60 of `richDiagram` under six option sets
(default, horizontal, screen, overview, packed side by side with even rows, a width of
500), seeds 61 to 120 with phases and records, groups, notes and marks and numbers, or
a hostile title (default and screen), `richDiagram(1942)` (default and screen), four
dense diagrams of 105 steps in four lanes and two of 60 in three (screen). None
differed. The heavy tier's seeded diagrams and `examples/large` hold the same. The
search's step counts are the same, so no budget of `test/effort.test.js` moved.

**Tests**: `test/fingerprints.test.js` (28 drawings of seeded diagrams, hashes stored
in `test/fingerprints.json`) and `test/heavy/fingerprints.test.js` (303, the dense
ones among them); both hashes were written by the build before this change
and pass after it, and `SUIREN_UPDATE_FINGERPRINTS=1` writes them again after a change
that is meant to alter drawings. `test/routerdata.test.js`: the queue against a sorted
list (5,000 operations, many ties, growing from four entries), the close lines (14 px is
not close), the moves against the arrays they come from, a port's reach remembered and
used, the count of bundles' trunks. Of 18 changes to the built code, 14 failed a test;
the four that passed are a check that never applied (the bar, removed), a change that
was no fault (a trunk's owner found without the cache), mixing the two caches of a
trunk's owner (no route takes both kinds of trunk in the cases tried), and leaving out
the arrow's own bundle in "on another bundle's trunk", which keeps the exact meaning of
the code before (DD-057) but changed no drawing among the 530 and 72 made for it.

**Not taken**:
- A four-ary heap, a heap whose hole sinks to a leaf first, and a state's cost, stamp,
  and parent side by side in one buffer: no gain or slower in interleaved runs.
- Decrease-key instead of stale entries (7 to 9% of the pops): the steps would be fewer,
  and the count is what the retries read; keeping the count exact would need the keys
  of the dropped entries.
- Skipping the near search when the wider one will be needed: the near result is kept
  when the wider one is no cheaper, so the drawing could change, and so would the count.
- A tighter or no window, a better bound: each changes which states are expanded, so
  the count, and through the retries possibly the drawing.

**What is left**: the search itself (the queue is 18% of the dense diagram, a state's
best cost 6%, misses in memory); the label placement (`labels.ts`, 8% of the dense
diagram, outside the router); the steps of the search grow with the grid of a pass with
more room. A search that expands fewer states (decrease-key, a tighter window, a better
bound) would be next, with the effort budgets set to what it measures and the drawings
checked against the fingerprints and `tools/readability.mjs`.

**Alternatives considered**:
- Counting fewer steps for the same routes → the count would change its meaning, and
  the retries with it (above)
- Caching the routes of a pass for the next pass with more room → the positions differ,
  so every route can differ; a check that a route is still the best costs a search

**Rationale**: The cost of a pass was in work done many times over (per step, per
arrow, per element) that depends on less than it was asked for; doing it once keeps the
search exactly as it was, so the proof is a comparison, as in DD-071.

**Note, 2026-12-27**: where the environment variable `CI` is set, the fingerprints are not written
again: a run that writes compares nothing, so there it fails with a message that says so.
