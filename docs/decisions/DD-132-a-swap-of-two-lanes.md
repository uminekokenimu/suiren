# DD-132: A Swap of Two Neighbouring Lanes, Suggested

**Status**: Current. Beside DD-022 (the suggested order of all lanes).

**Question**: Arrows cross mostly because lanes that hand work to each other stand far apart.
How can the tool help with that, when the order of the lanes belongs to the author?

Measured on 0.2.2 over 41 samples (`examples/` without `large/` and the drive unit): of copies
of shared steps, linked diagrams, one drawing per case, colours, marks for far arrows, and the
order of the lanes, the order did most, and it changes neither the notation nor the content:

| Form | Crossings | Long arrows | Samples changed |
|------|-----------|-------------|-----------------|
| As written | 192 | 99 | - |
| The best single swap of two neighbouring lanes, first lane kept | 95 | 107 | 15 |
| The same, applied again until no swap helps (at most 3) | 89 | 113 | 15 |
| A swap only where no arrow gets long by it | 121 | 89 | 10 |
| The order of `suggestLaneOrder`, taken only where its trial drawing has fewer | 118 | 71 | 15 |

**Decision**:
1. **The check suggests one swap, and only when asked**: `suiren check --lane-swap`, or
   `laneSwap` in `CheckOptions` (`true`, or the layout options the diagram is drawn with). It is
   a note of the kind `lane-swap`. Without the option the check draws nothing and finds what it
   found. The tool never reorders by itself: the written order carries meaning.
2. **The candidates** are every two neighbouring lanes, except a pair with the first lane (the
   reader's anchor; freeing it gained one crossing of 192) and a swap that would take apart a
   group of lanes, or a step across lanes that is one box now (DD-124). **The choice** is the trial drawing with the fewest crossings, if fewer than now;
   on a tie the fewer lanes passed; then the earlier pair. A few drawings decide it: one of the
   diagram and one per candidate, at most one less than there are lanes, and a single one where
   nothing crosses. With `laneOrder: "auto"` there is nothing to suggest.
3. **The note tells the price**: the crossings before and after, and the lanes that arrows pass
   (the boundaries between the two ends of each arrow, summed; from the nearest lane of a step
   across lanes). Fewer crossings can cost longer arrows, so the author sees both and decides.
4. **A crossing is a point where the drawing shows one** (`crossingCount` in `linemarks.ts`):
   the points of the gaps that DD-048 leaves. Arrows that share a line are one line there, and an
   arrow drawn as two stubs (the screen mode) crosses nothing. That measurement counted pairs of arrows:
   a trunk of five arrows that one arrow crosses is five for it, and one for a reader. So the
   numbers here are lower: 112 points are 191 pairs.
5. **The fix exchanges the two definitions** in the text, each from its alias to the end of its
   line, so a comment on the line moves with its lane; indents and line ends stay. It is not
   `preferred`. It is offered only where the new text parses to exactly the old diagram with the
   two lanes exchanged, so the order and the crossings are the ones told.
6. **A finding without a fix**, rather than a risky edit, where:
   - a line of comment stands above either definition, below the lane before the pair: it may
     tell of one lane, and would then stand at the other;
   - something between the two definitions needs the first of them: a step, or a `group` line.

   No swap found in the samples has either.

**Measured on this engine** (the same 41 samples; crossings as points, pairs in that measurement's way,
long arrows over 800 px):

| | Crossings | Pairs | Lanes passed | Long arrows |
|---|---|---|---|---|
| As written | 112 | 191 | 1002 | 99 |
| After one fix | 75 | 98 | 1011 | 104 |
| After fixes until none | 68 | 87 | 1025 | 106 |

15 samples change, by 22 swaps, 3 at most in one (`manufacturing/assembly.swim`: 15 → 2 → 1 → 0).
Every fix gives the order and the number promised, over all of them (`test/heavy/laneswap.test.js`).

**Two ways with different costs, and the simpler one taken**:
- *Which crossings*: the gaps already computed for the renderer, counted as points, or a counter
  of its own. The gaps: a second geometry could disagree with the picture.
- *How the fix knows the lanes*: from the finding's line, or by drawing the trials again. The
  line: a fix costs one parse and no drawing.
- *A swap that takes the lanes of a step across lanes apart* (DD-124): allowed, or left out as
  `suggestLaneOrder` leaves it out. Left out: the box would be drawn in two parts with a tie, and
  the note tells crossings and lanes passed, not that. A suggestion must not change the look of a
  step unasked, and one rule for both orders is less to learn. No sample's swap did it. A step
  whose lanes are apart already is free: a swap may bring its lanes together.
- *Limits*: a trial over the `limits` given is an error, as for any drawing, not a candidate less:
  a suggestion must not depend on where a bound happens to lie.

**What other tools do**: Mermaid's swimlane has `automaticLaneOrdering`, a weighted linear
arrangement by distance, off by default "because the source order can carry meaning"; yFiles lets
each lane be fixed or placed "to minimize edge lengths"; ELK Layered has `considerModelOrder` to
weigh the written order against crossings; BPMN practice (Camunda's guide to readable models) tells
the author to rearrange lanes by hand. None of those looked at suggests a swap with its numbers
and leaves the decision to the author.

**Alternatives considered**:
- Reorder by default, or in the drawing alone → the text would no longer say what is drawn
- Only swaps after which no arrow is long → keeps 121 of 192 crossings where the plain rule keeps
  95; the numbers in the note leave that to the author
- Several swaps in one finding → more to judge at once; checking again after a fix gives the same
- An estimate from the arrows instead of drawings → that is `suggestLaneOrder`; the number could
  not be promised

**Not in this piece** (rows in the TODO): VS Code, Markdown drawings, the whole order of
`suggestLaneOrder` as a second suggestion, swaps of groups, a line in `llms.txt`.
