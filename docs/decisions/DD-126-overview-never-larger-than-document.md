# DD-126: The Overview Mode Is Never Larger Than the Document Mode

**Status**: Current. It changes what [DD-049](DD-049-screen-layout.md) says about size
(nothing until now).

**Question**: `overview` is the mode for seeing a whole diagram, yet 8 of the 43 samples
came out larger in area than in `document`, and 12 with horizontal lanes. Packed groups
side by side widen their lanes while other lanes set the height (DD-038), and names
wrapped at 120 px make rows, or horizontal lanes, thicker. May the mode trade
readability for size, or lay out twice?

**Decision**:
1. **Readability is not traded for size.** No packing rule of its own and no mix of
   options chosen per diagram. Each one that was tried made some sample worse to read:
   the smallest of four mixes, and side tiles fitted to the height of the other lanes,
   took the drive unit from 0 arrows that cross at their heads to 63 and 36, and the
   latter the 1000-part machine from 90 to 5,608.
2. **Of its own layout and document mode's, the smaller one is drawn**, both of the same
   source and options; its own where they are as large as each other. The result still
   says `mode: "overview"` (`data-mode`), the mode that was asked for. The area is that
   of the layout: the title counts, the legend below the drawing does not (its lines
   depend on the width of the picture; in every sample the picture is not larger either). So a title may tip the choice
   between two layouts of nearly the same size, the one case where it changes more than
   its own band ([DD-081](DD-081-visible-title.md)).
3. **Usually one of the two is routed.** Placing the steps gives the size of the lanes
   and rows, and takes little time. Arrows and labels beyond the lanes, and passes with
   more room, only add to it. So the one that is smaller when placed is routed, and if it
   comes out no larger than the other was when placed, the other cannot win. Otherwise the
   other is routed too, and the smaller drawing taken. Of 86 layouts of the samples (both
   orientations) 2 route both. Where both place everything alike, one is made.
4. **With `maxWidth`** (DD-035) the text may wrap narrower than was planned, so both are
   made: such a layout takes up to twice as long. A drawing that fits the width is not
   given up for one that does not, even if it is larger: an option given explicitly wins.
5. **With `limits.work`** (DD-073) the work of both counts. When it runs out in the
   second, the first is drawn, so there the size is not promised.

**Numbers** (area of `overview` against `document`, in percent, where it was over 100;
now 100 each):

| Sample | Lanes | Before |
|--------|-------|--------|
| manufacturing/drive-unit | vertical | 111.4 |
| manufacturing/assembly | vertical | 110.6 |
| stress/narrow-letters | vertical | 103.2 |
| stress/text-widths | vertical | 101.8 |
| business/order-to-cash | vertical | 101.3 |
| technical/ci-cd-pipeline | horizontal, its own | 101.1 |
| ai/agent-guardrails | vertical | 100.9 |
| technical/event-driven-order | vertical | 100.2 |
| business/procure-to-pay | horizontal | 128.3 |
| manufacturing/drive-unit | horizontal | 115.9 |
| service/field-repair | horizontal | 103.9 |
| diff/purchase-approval.old | horizontal | 103.3 |
| technical/batch-plant | horizontal | 102.1 |
| business/onboarding | horizontal | 101.8 |
| business/returns-claims | horizontal | 101.6 |
| business/moving-in | horizontal | 101.4 |
| technical/iot-firmware-rollout | horizontal | 100.4 |
| screen/iot-firmware-rollout | horizontal | 100.3 |
| manufacturing/assembly | horizontal | 100.2 |

No other drawing changed, in any mode; the 1000-part machine keeps its own layout. CPU
time of the mode, medians on a busy machine, before and after: the machine 3,183 and
3,246 ms (horizontal 3,403 and 3,500), the drive unit 163 and 169 ms (170 and 183), the
assembly 33 and 37 ms (29 and 31).

**Alternatives considered**:
- Two complete layouts every time → twice the time of a mode made for the largest
  diagrams, for an answer that is nearly always known before the routing
- The choice by the placed sizes alone → free, but wrong where arrows run beyond the
  lanes or a pass needs more room: procure-to-pay and moving-in, horizontal
- A promise on width and height each → an overview may well be wider and lower

**Implementation**: `place` in `placement.ts` is the part of a layout before the routing
(DD-140), `leastArea` in `finishing.ts` its size, and `smallerOfTwo` in `integrating.ts` chooses. Tests: `test/modes.test.js`
(samples, options, titles, the work), and in the heavy tier every sample, random diagrams,
and the machine.
