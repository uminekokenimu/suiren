# DD-133: Separate Flows One Below the Other

**Status**: Current. It adds to DD-009 (a taken cell pushes a step down) and DD-075 (phases).

**Question**: Two flows in one lane that share no arrow were drawn woven into each other: six
steps, one per row, the two flows in turn, and every arrow around a box of the other flow. A
reader takes them for one tangled flow. How should flows that have nothing to do with each
other stand?

**Why it happened**: the ranking goes breadth-first from all entry steps at once and gives each
step the first free row of its lane. The entries of both flows take rows 1 and 2, their second
steps rows 3 and 4, and so on. Nothing in the layout knew that a diagram may hold several flows.
Phases kept them apart only by chance, one flow per phase; a bar or a step across lanes could
land between two steps of another flow that leaves its lane and comes back.

**Decision**:
1. **A flow** is the steps joined by arrows, whatever way these point, loops included
   (`flowNumbers`, `flows.ts`). A step without arrows is a flow of its own. Flows are numbered
   by their first step in the text.
2. **Two flows are woven** when in some lane the rows from the first to the last step of one
   overlap those of the other. A bar and a step across lanes count in every lane they reach over.
3. **Woven flows stand one below the other, the one that begins higher above**: of two, the one
   whose first row in the first ranking is higher stays, and the other starts below its last
   row, in all its lanes. If both begin on the same row, the one written first stands above.
   The order is fixed once, from the first ranking (`FlowPart.place`), so no two flows can come
   to follow each other. The steps are ranked as before; the flows found woven follow each
   other, and the steps are ranked again until none is woven. Each round adds a pair that stays
   apart from then on, so it ends.
4. **Within a phase**: a phase keeps its rows (DD-075), so the flows are ordered inside each,
   by the rows on which their steps of that phase begin.
5. **Everything else stays**: flows that share no lane stand beside each other, and so do flows
   that share a lane without being woven. A diagram of one flow is ranked once, as before.

It holds in every mode and in both orientations, since both turn the finished rows (DD-043).

**Measured** (document mode; crossings as a reader counts them, DD-132):

| | Several flows | Changed | Height | Crossings | Bends | Length of arrows |
|---|---|---|---|---|---|---|
| 42 samples | 1 | 1 | 450 → 450 | 0 → 0 | 6 → 6 | 2,145 → 1,945 |
| 300 `randomDiagram` | 0 | 0 | | | | |
| 300 `richDiagram`, all kinds | 60 | 25 | 45,288 → 45,994 | 401 → 385 | 1,282 → 1,235 | 499,741 → 467,438 |
| 300 pairs of random flows in the same lanes | 300 | 224 | 240,969 → 278,839 | 2,882 → 1,128 | 7,983 → 5,005 | 2,022,333 → 1,621,520 |

(The sums are over the changed drawings.) The sample is `stress/names.swim`, whose loose step stood
between two steps of the flow. No diagram of one flow changed, here or in the other modes and
horizontally. The price is height: the pairs are 16% taller, for 61% fewer crossings. Of the 224
pairs four have more crossings than before, by three at most, and of the 25 rich ones one, by one.

**Which flow stands above**, measured with four rules. In the sets above the flow written first
never begins lower than one it is woven with, so the rule taken and the order written give the same
drawings there. The other two give the same numbers, except "the larger first" in the pairs (1,122
crossings instead of 1,128). A further set has the shape in question: the same 300 pairs with one
to four loose steps written first, in the lane where the first flow starts. Each rule changes 213
of them. "Displaced" counts the diagrams with a flow that began on the first row and no longer
does; in brackets, those where that is the largest flow.

| 300 pairs below loose steps | Height | Crossings | Bends | Length of arrows | Displaced | Displaced in the plain pairs |
|---|---|---|---|---|---|---|
| No rule | 273,391 | 2,608 | 7,446 | 1,956,599 | | |
| **Begins higher, then written first** | 301,638 | 1,089 | 4,976 | 1,577,359 | 0 (0) | 153 (76) |
| Written first (the rule at first) | 322,741 | 1,084 | 4,789 | 1,553,488 | 142 (75) | 153 (76) |
| Larger, then written first | 312,538 | 1,094 | 4,852 | 1,565,240 | 79 (12) | 182 (14) |
| First arrow written, loose steps last | 322,741 | 1,084 | 4,789 | 1,553,488 | 142 (75) | 153 (76) |

The rule taken adds 10% of height where the order written adds 18%, and leaves every flow at the
top that began there. Against the order written it has 5 crossings more in 1,084, 4% more bends, and 2% more length: the flow
that stays runs past the loose steps instead of below them.

**Alternatives considered**:
- The order written, whatever the rows: the rule at first. A small flow written first below loose
  steps of its lane moved a whole main flow, which began on the first row, below itself: the
  start no longer stood at the top, and nothing was gained by it
- The larger flow first: it keeps the largest at the top more often when both begin there, but
  then a step added to one flow swaps the two, and the author cannot choose by writing one first
- The order of the first arrow written: differs from the order written only when steps are
  declared before the arrows, and does not help the case above
- Flows that share a lane always one below the other, woven or not: simpler to say, but it changes
  60 of the rich drawings instead of 25 and takes 273 of the pairs. The ones it adds were not
  woven: they grow taller, and among the rich ones seven instead of one get more crossings
- Side by side within the lane: a lane has one line on which its steps stand; a second one makes
  every lane wider and is a layout of its own
- Start the later flow below the earlier one only in the lanes they share: less tall, but its
  first steps would stand beside the earlier flow and its later ones far below them
- Go depth-first through the flows instead of breadth-first: moves steps of diagrams of one flow

**Consequences**: a step without arrows that stood between two steps of a flow now stands below
the whole flow, or above it when it begins higher, or on the same row and is written first. A
flow written first can stand below a later one, when other steps of its lane push its start
down. Grids of separate
flows in one lane no longer stand side by side with `packedGroups: "side"` (DD-038); grids of one
flow do.
