# DD-156: A Long Label on Two Lines

**Status**: Current (2026-12-27). It takes up what [DD-063](DD-063-room-for-labels-on-straight-arrows.md) left of its
item 6 for long labels, and changes [DD-026](DD-026-ink-style-meaning-without-color.md) in one point: a label is still one tag,
which can now hold two lines.

**Problem**: A label stands on its line, and a straight arrow between two steps is made as long as its label needs
(DD-063). Where the line runs as the text does (across to another lane with vertical lanes, along the lane with
horizontal ones) that is the whole width of the text: `A long label on an arrow` is 152 px wide in its tag and needs
182 px of line, so two lanes move apart by all of it, or a row gets that much longer.

**Decision**:
1. **A label whose text is wider than 10 em of its font, 120 px at the default size, has two lines** where the
   stretch of its line that it stands on or beside runs as its text does. The lines are as even as the words allow
   (`twoLines` in `src/labelsizes.ts`).
2. **It breaks where a name breaks** (`src/wrap.ts`: Latin between words, Japanese between phrases and words). A
   word stays whole, so a label of one word has one line however long it is.
3. **On a stretch across its text it keeps one line.** There a label takes its height of the line, 16 px, and two
   lines would take 30. Either way a long label takes the less of its line.
4. **One size for placement and labelling**: `labelSize(label, measures, alongFlow)` gives the size on a stretch along
   the flow or across it. Placement makes room by it before anything is routed, and labelling makes its places by it.
5. **On two lines a label goes on a stretch only where 20 px of it stay bare** beside the head (`labelRoom`, DD-146;
   10 px where the arrow has a head at both ends);
   on a shorter one it stands beside the stretch, where it stood with one line. A label of one line goes on any
   stretch 16 px longer than itself, as before.
6. **The tag tells the renderer.** A tag as high as two lines holds the two lines, and the renderer breaks the text
   again by the same rule; the place of the break follows from the text alone, not from how text is measured, so
   both find the same lines. The result of the layout has no new field: `label` is the whole text, and `labelBox`
   is the tag. In the SVG the two lines are `<tspan>`s of one `<text>` whose `<title>` is the whole label, as for
   the wrapped name of a group of lanes; the descriptions for screen readers say the whole label.
7. **The ways to write a label are tried place by place.** A long label can be written as placement made room
   for it (items 1 and 3), with one line on every stretch, and on a straight line between two steps also with
   its two lines whichever way that line runs. The places of all these ways are tried in one order along the
   arrow, the place nearest to its start first (DD-062), and at one place the ways in the order given here. So
   a label has two lines wherever they have a clear place as near to the start as one line has, and where they
   have none there it keeps one line near the start, rather than move along its line or beside the lanes.
8. **Two lines are given no room of their own.** They are there to save room, and three rules keep them from
   costing it:
   - A label that finds no clear place on the room made for its two lines, because another line crosses it,
     reports no penalty: the drawing has paid for that room, and is not made again with more room everywhere
     for the same label (DD-066).
   - The rounds with more room are tried and chosen as if every long label had one line, which the labelling
     says in a second look at a round (`labelOnOneLine`). Then the first round is drawn that is as good with two
     lines as the chosen one is with one. So two lines can save rounds, and buy none that one line would not be
     given. A first round without a fault is the drawing, and needs no second look.
   - Where the first round leaves a label without a clear place and has no arrows in conflict, the same round
     is drawn with one line for every label: the hint `oneLine` to placement, which then makes the room of one
     line, and says so in the placed diagram (`oneLineLabels`), by which the labelling writes one line. If that
     round reports less, the second lines have cost a label its place, and the rounds with more room would pay
     for them: the diagram is drawn with one line for every label, its rounds as they always were. This is one
     more pass of the router for the sake of a label, made only while the drawing has cost little (DD-066), and
     not made where one line for every label leaves every step where it stood. A drawing that is made narrower
     to fit a width (`maxWidth`) is not asked: one line for every label moves lanes apart, and the rule reads
     the faults of a round, not its width.

**What was tried**, on the 43 samples and the seeded diagrams 1 to 300 of `richDiagram`, as written and with
horizontal lanes, each against the room of DD-146 as it stands:
- *Two lines on every stretch*: where the text lies across its line the label is 30 px of it instead of 16, and a
  gap of 46 to 59 px grows. 16 of the 300 drawings got larger and 29 smaller; with horizontal lanes the texts that
  hide their line went from 9 to 13.
- *Two lines along the text only* (item 3): 4 larger, 20 smaller; with horizontal lanes 4 larger, 40 smaller, and
  still 13 texts that hide their line: at a fork/join bar, where no room is made, the shorter label now fitted on
  a stretch that it had stood beside.
- *With item 5*: the same sizes, and 8 texts that hide their line instead of 9; none in the samples either way.
- *The limit*: at 8 em the same drawings change as at 10; at 12 em none does, since the long label of the seeded
  diagrams is 12 em wide. 10 em is 20 Latin letters or 10 kanji.

**Result**, each drawing against the same diagram with one line for every label:

| Diagrams | Smaller | As large | Larger | Area of all |
|---|---|---|---|---|
| The 300 seeded diagrams, as written (a long label is in 112 of them) | 22 | 278 | 0 | 0.8 % less |
| The same with horizontal lanes | 46 | 253 | 1 | 5.7 % less |
| The same in overview mode | 27 | 273 | 0 | 1.5 % less |
| 900 generated diagrams with a long label on most arrows | 634 | 259 | 7 | 14.0 % less |

The generated diagrams have 2 to 6 lanes, upright or horizontal, 4 to 7 steps with one decision, and labels in
English, Japanese or both (`longLabelDiagram` in `test/longlabels.js`). One sample changes,
`stress/narrow-letters`, 518 × 558 instead of 658 × 558. A drawing without a long label is as before, byte for byte.

Items 7 and 8 were measured on the 900 generated diagrams. With items 1 to 6 and the first two rules of item 8
alone, 18 of them were larger than with one line for every label, the worst 2.27 times: the second line of one
label had cost another its place, and the drawing took five rounds. The last rule of item 8 is asked in
100 of the 900 and draws 13 with one line for every label; in the seeded diagrams it is asked 5 times in 900
drawings and changes none. With item 7 the labels stand 123 px from the step that their arrow leaves, on
average, instead of 127 px (141 px with one line for every label), and 16 of the 900 seeded drawings change, each at
the size it had.

**What it costs**:
- Eight of these drawings are still larger than with one line for every label. In seven the first round is
  clean either way, and the drawing takes more beside its lanes and rows: it is 7 to 46 px wider or higher,
  1.5 to 4 % of its area. They are six of the generated diagrams, which are not looked into further, and the
  seeded one, where a tag of two lines on the outermost line of the last lane reaches 2 px over the edge of the
  lanes and a tag of one line stays inside. The labelling does not read where the lanes end. In the eighth, a
  generated diagram, the first round with one line for every label has the same fault, and the rounds with
  more room end 13.5 % larger.
- In 3 of the 13 diagrams that the last rule of item 8 draws with one line for every label, the rounds with two
  lines would have ended 5 to 9 % smaller: the rule reads the faults of the first round, not the size in the end.
  In the other 10 the drawing is 5 to 56 % smaller for it.
- A drawing whose first round has a fault and that has a long label takes the rounds that one line would be
  given, also where two lines have their place sooner: the routing of those rounds is made, and not drawn. The
  round with one line for every label is routed too, also where it is not taken: 87 of the 1,770 passes of the
  router for the 900 generated diagrams.
- Time. The layout of the 900 generated diagrams, whose labels are nearly all long, takes about half as long
  again as with one line for every label, which is what 0.3.2 drew (4.3 ms a diagram instead of 3.0 ms, the
  median of five turns on one machine). A fifth of that time is the second placing of the labels with one line
  each, by which the rounds are chosen; a tenth is the breaking of the same texts into lines again in every
  placing; the rest is the places of the other ways to write a label. The seeded drawings take less time than
  in 0.3.2, 5 % as written and 15 % with horizontal lanes, since two lines save rounds; items 7 and 8 cost 2 to
  3 % there.
- A program that draws the result of the layout itself sees a higher tag and the whole text. It has to break the
  text as the tool does, which the package does not export; a field with the lines would say it, and needs the
  finishing of the diagram to carry it.
- The break is as even as the default widths of the letters say. With `textMetrics: "monospace"` or `"wide"` it
  can be a word off the most even one; the tag is always as wide as its wider line needs.

**Alternatives considered**:
- Three lines or more → a tag across more of the neighbouring lines for little more room
- Breaking by the measure of the options → the renderer is not told them, and would break elsewhere than the tag
  was made for
- A narrower font for long labels → the text gets harder to read exactly where there is most of it
- Drawing every diagram that has a long label a second time with one line for every label, and keeping the
  smaller → every such diagram is routed twice; the last rule of item 8 routes again only where the first
  round has a fault of a label
- Every way to write a label tried in turn over all its places, the way placement made room for first → a
  label moved along its line, or beside the lanes, away from where a reader looks for it (DD-062): in one of
  the generated diagrams 680 px from its decision, in a drawing 945 px wide instead of 830

**Implementation**: `twoLines`, `labelLines`, `labelSize`, `labelHeight` and `labelLineDistance` in
`src/labelsizes.ts`; `withLabelRoom` in `src/positions.ts`; `formsOf`, `wantedFor`, `isRoomForTwoLines`,
`placeLabel`, `plainPlaceOfWays` and `candidatesAlong` in `src/labels.ts`; `labelOnOneLine` in
`src/labelling.ts`; `bestOfRounds` and `firstOnOneLine` in `src/integrating.ts`; the hint `oneLine` in
`src/forms.ts` and `place` in `src/placement.ts`; `renderEdge` in `src/renderer.ts`. Tests in
`test/labellines.test.js` and `test/labelguard.test.js`; all of the generated diagrams in
`test/heavy/labelguard.test.js`.
