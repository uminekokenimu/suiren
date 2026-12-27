# DD-137: The Measures of a Drawing

**Status**: Current. Beside [DD-048](DD-048-line-kinds-directions-junctions-and-crossings.md) (readability measures) and
[DD-132](DD-132-a-swap-of-two-lanes.md) (the number of crossings). Points 1, 3, and 6 are amended by
[DD-147](DD-147-measured-and-checked-beside-the-product.md): `evaluate` and its order
stand with the tests; the plain sums and the comparison stay in the tool.

**Question**: The layout tries several drawings of a diagram and keeps one, by conflicts and by labels
without a place. It could not say that an arrow has needless corners or that two arrowheads stand side by
side. What makes one drawing better than another, said in one place and as data?

**Decision**:
1. **`evaluate(drawing)` measures what is drawn**, in `test/evaluation.js` (DD-147). It reads boxes, lines, and
   labels, not how they came about: a finished diagram and a few boxes and lines written by hand are
   measured alike. It moves nothing.
2. **The measures**, each of which can be checked by eye in a picture:

   | Measure | In the picture |
   |---|---|
   | corners | how often the line of an arrow turns |
   | leaves, enters | the side of the step an end stands on, and the part: in the middle, near the middle, nearer a corner |
   | ends off the middle | ends that are not in the middle of their side. An end at a fork or join bar, or at a step across lanes, does not count: it has no choice |
   | arrowheads beside each other | two arrowheads next to each other on one side of a step. Arrows joined into one line with one head are none |
   | overlaps | two arrows on one line that are not joined: of two kinds, or with no step in common |
   | labels on a step, on a line | a label that covers a part of a step (beside the tip of a diamond is free), or of another arrow's line |
   | bare line of an arrow with a text | how many px of the whole line are neither under the arrow's text nor under an arrowhead |
   | texts that hide their line | texts that leave less than 20 px of it bare (DD-146) |
   | crossings | for the whole, the points at which lines cross; for one arrow, how often it crosses others |
   | crowded gaps | between the steps of two neighbouring lanes, more lines run along than have room |
   | length, size | how long the lines are, and how large the drawing is: width, height, and area |

   Beside them stand two reports, when they are handed in: the conflicts of the routing and the penalty of the
   labelling, and both weighed into one number (`reportedFaults`). They are no measures: a picture need not show them.

   The size and the reports need no look at the lines. `plainSums` gives them by themselves, and `evaluate` has
   them from there.

3. **The order** (`ORDER` in `test/evaluation.js`) in which `better(a, b, order)` compares two drawings; the first sum that differs decides:
   1. the faults: overlaps, labels on a step, labels on a line, texts that hide their line. There the drawing says something wrong
      or cannot be read, which no beauty makes up for. The last and least of them is a text that hides its
      own line: the three before it say something false, this one only hides something true;
   2. corners: each one is a place where the eye can lose the line;
   3. ends off the middle: an arrow leaves and enters by the middle of a side unless something forces
      otherwise, so that the reader finds it where it is expected;
   4. arrowheads beside each other: they read as one, or as belonging to the wrong line.

   Crossings, length, and size are measured and decide nothing in this order. The order is a
   parameter: another one can be tried without a change of the measures.
4. **It compares two drawings of one diagram.** The sums grow with the diagram, so they say nothing
   about two different ones.
5. **The thresholds are named constants** with their reasons: the middle of a side is
   within 5% of its length; right beside is 40 px or less, since the tool's own ends stand 16 or 32 px
   apart; the same spot is less than 0.5 px.
6. **Used by the layout, not offered at the entrance.** The integrating part asks it which of two drawings is
   kept, in orders of its own (DD-143). They read plain sums alone, so a layout does not measure its lines. `index.ts` does not export it, since names and thresholds may still change (DD-134).

**Beside the measures there are**:
- *`tools/readability.mjs` (DD-048)* counts special faults over all samples and holds them to a budget.
  Some look alike and differ: its `crowdedHeads` are heads less than 16 px apart of arrows that do not
  merge, the measure here goes to 40 px. It is a tool for the development and not in the package.
- *`crossingCount` in `linemarks.ts` (DD-132)* counts the points where the renderer leaves a gap. The
  evaluation counts for itself, to use nothing but the forms; a test holds the two equal on the samples.

**Limits**:
- The order alone would pay any size for one corner less. Whoever chooses between drawings of different
  size needs a bound on the size too.
- Parts of a packed group are met off the middle on purpose, which swells the sum for such diagrams. It
  is the same in both drawings that are compared.
- Measuring takes well under a millisecond for a usual diagram and about 45 ms for the machine of 1000 parts. For that the straight pieces are sorted by where they stand, so that only those near
  each other are compared, and lines that run along exactly one stretch are looked at together. Where hundreds
  of arrows that may not be joined lay on one stretch, it would take longer.
- Lines are taken to run straight across or straight down, as the tool draws them.

**Alternatives considered**:
- One number with weights → nobody can say why one drawing won, and every new measure moves all weights
- The measures of the readability tool moved into the core → most of them count rare faults of the
  router; they do not say which of two sound drawings is the better one

**Implementation**: `plainSums` and `better` in `src/evaluation.ts`; the forms `Whole`, `Measured`, and `Verdict` in
`src/forms.ts`; `evaluate` and `ORDER` in `test/evaluation.js`, with what they read and give as comments. Tests in `test/evaluation.test.js`.
