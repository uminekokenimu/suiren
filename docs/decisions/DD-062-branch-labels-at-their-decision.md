# DD-062: Branch Labels Sit at Their Decision

**Status**: Current. Refines DD-015 and DD-048 (labels on their own line).

**Problem** (DD-058, finding 3): a reader looks for "yes" and "no" at the diamond. Of
the 182 labeled branches in the samples, 17 had their label more than 60 px from their
decision and 4 nearer to another decision than to their own: "不合格" of `書類通過?`
13 px from `一次評価` (`business/hiring`), "Yes" of `Paid on Time?` at the arrowhead
(`business/order-to-cash`), "自社起因" 872 px away (`business/returns-claims`). Three
causes:
1. Spots were tried near the start of every segment first, and only then further
   along each segment. When the spot at the start of the first stretch was taken, the
   label jumped to the start of the next segment instead of moving 24 px on.
2. A decision was tested as its bounding box, so the spot right beside a tip, in an
   empty corner of that box, counted as covering the step.
3. A segment that another arrow joins or leaves halfway counted as shared from end to
   end, so a branch whose line a merge joins 100 px from the diamond had no stretch of
   its own.

**Decision** (`labels.ts`):
1. **Nearest to the source first.** Every spot on and beside the route carries its
   distance along the route; spots are tried in that order. A spot beside the line
   counts as one 48 px further along: on the line is still better (DD-048), but not
   from far away.
2. **A decision is a diamond.** A label may use the corners of the bounding box and
   keeps 4 px from the slanted sides. The invariants (`labelOverNode` in
   `test/invariants.js`) and the visual check test the same shape.
3. **Only the part others run on is shared.** The arrow's own stretches still come
   before shared ones.
4. **A measure and a budget**: `farLabels` in `tools/readability.mjs` counts branch
   labels more than 60 px from their decision; `test/readability.test.js` holds the
   samples to it.

Result on the samples: 3 labels more than 60 px away instead of 17, none nearer to
another decision; 14 labels beside their line instead of 8 (six sit beside the line at
the diamond, where the spot on the line was 65 to 114 px away). In random diagrams 14%
of the branch labels are more than 60 px away instead of 22%, and 0.6% nearer to
another decision instead of 3.2%. 22 samples change, in label positions only.

**What is left**: a branch that runs with others from the diamond on (a decision with
more than six branches of one kind, or a line crossed right at the tip by an arrow
routed earlier) has no free spot at the decision; its label goes to the first free
spot, and the three far labels of the samples are of this kind.

**Alternatives considered**:
- Routing labeled branches first, so that nothing crosses their first stretch →
  changes the order of every route (shortest first, DD-015) for the sake of a few
  labels
- Letting a label cover a crossing line near the decision → the visual check's rule
  that no line runs under a label (strict in CI) would have to go
- A longer stub at a labeled exit, to make room on the line → moves bends away from
  the diamond in every diagram, also where the label fits beside the tip

**Rationale**: The rules for a good spot were right; the order in which spots were
tried was not, and two tests were coarser than the drawing. Sorting by distance makes
"near its decision" the first criterion without giving up "on its line".
