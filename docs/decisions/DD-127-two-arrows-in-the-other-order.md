# DD-127: Two Arrows That Cross Twice, Routed in the Other Order

**Status**: Taken back before its release by [DD-136](DD-136-lines-slid-not-routed-again.md): nothing is routed again; the files
named under Implementation are gone with it. After DD-095 and DD-097: the one thing they name as not tried,
the order of the routing with both arrows of a pair in view.

**Question**: Arrows are routed one after another, short ones first, and a routed arrow
never moves. Two arrows that cross each other twice are left where only the earlier one
could make way (121 pairs on the seeds 1 to 300 of `richDiagram`). Does the other order of
the two help, and what does it cost?

**Finding**: Yes. Which of the two should find its way around the other shows only when
both are drawn. The earlier arrow cannot be taken out alone, since others have joined its
trunk, so the arrows are routed again with the two exchanged. That is a second routing, too
dear for a large diagram, where such pairs are many and each routing takes seconds, and
some ten milliseconds for one of thirty steps.

**Decision**:
1. **After the last pass** (the one the layout chose, without conflicts), while two arrows
   cross twice, one pair is taken: the arrow routed first moves to the place of the other
   in the order, and all are routed again at the same spacing. When that was tried for
   every pair, the later one moves to the place of the first.
2. **Kept only when better**: fewer pairs that cross twice, and no more close runs,
   crossings of arrows with a step in common, climbs, steps aside, or crossings at
   arrowheads (each counted over the whole diagram as `tools/readability.mjs` does), no
   conflict, no higher penalty of the labels, and no more labels beside their line. The
   next pair is then moved on top of it.
3. **Bounded work**: only where the layout has taken at most 600,000 steps of the search
   so far; at most 12 tries, which start only while they fit into 600,000 steps more. The
   tries count in `work` (and in `limits.work`, DD-073: when it runs out, the drawing that
   is there stands), but not as passes.
4. **Only pairs that cross twice** are a reason for a try, not close runs: with them too
   the close runs fall further (265 → 172), for twice the extra work, and the pairs hardly change (73 and 87 left).

**Results** (`richDiagram(seed)`, default options):

| Seeds | Pairs crossing twice | Close runs | Kin crossings | At heads | Climbs | Steps aside |
|-------|----------------------|------------|---------------|----------|--------|-------------|
| 1–300 | 121 → 78 (−36%) | 265 → 251 | 424 → 391 | 46 → 43 | 346 → 341 | 6 → 6 |
| 301–600 | 113 → 72 (−36%) | 198 → 190 | 362 → 352 | 48 → 48 | 372 → 369 | 4 → 3 |
| 601–900 | 145 → 82 (−43%) | 331 → 279 | 376 → 358 | 67 → 61 | 340 → 338 | 5 → 5 |

Nothing was tuned on seeds 301 to 600. No drawing gets larger. Of the samples only the
assembly draws differently: 2 → 1 pairs (1 → 0 in the screen mode), nothing else worse.

**Cost** (CPU, medians of five on a busy machine): the three diagrams that watch the
router's speed are over the bound and take the same steps as before: the 1000-part machine
3,388 and 3,401 ms, a hundred steps in four lanes 2,835 and 2,893, `richDiagram(1942)` in
the screen mode 865 and 880. **Small diagrams with such a pair pay**: the counted steps of
seeds 1 to 300 rise by 77% (CPU about 40%, some 10 ms a diagram), those of the first 20
seeds from 590,363 to 1,397,462, and those of all samples by 30%, all of it in two of them
(moving-in 26,241 → 77,804, assembly 20,404 → 122,023). A diagram without a pair pays
only for the look for one (`anyCrossTwice`).

**Alternatives considered**:
- Taking the earlier arrow out and routing it again → its trunk goes with it; the first
  attempt of DD-095 rebuilt the record of all other arrows and was not kept
- Every pair exchanged at once → 59 → 55 pairs on seeds 1 to 100: the exchanges spoil
  each other, and one bad one loses all
- A search over the order of the whole diagram → far more routings than one per pair
- A larger bound → the screen diagram above came under it and took 28% longer
- 6 tries → 104 pairs left on seeds 601 to 900, short of a third

**Implementation**: `routeorder.ts` (the count of the faults, the next move, the moved
order), `rerouted` in `rerouting.ts` (in `layout.ts` before DD-129), `RouterInput.moves`. Tests in `test/routing.test.js` and
`test/limits.test.js`; budgets raised in `test/effort.test.js`; fingerprints written again.

**Added on 2026-12-25: what it costs beside DD-129, and a bound**

The text above gives the cost of this decision alone, on diagrams of the first kind. On
diagrams with many arrows into one step it was three times the work of all their passes: 200
tries on 40 of them, 43 kept, the rest thrown away. The account of both decisions is in
[DD-131](DD-131-a-bound-on-routing-again.md), with two savings that change no drawing (a try
ends when it can no longer win; before the first moved arrow every search is known) and a
bound: all routings again together take at most as many steps as the passes did, or 20,000.
With it 89 pairs are left on the seeds 1 to 300 (78 without a bound) and 117 on 601 to 900 (82).
