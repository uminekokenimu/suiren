# DD-165: Labels and Names Are Not Worked Out Twice

**Status**: Current (2026-12-30). Extends DD-136 (the slide of finished lines), DD-048 and DD-062 (the
order of a label's places), and DD-034 (balanced lines). No drawing changes.

**Context**: On a diagram with many labelled arrows most of the time of a layout went into the
evening of the lines and the placing of the labels, not into the routing, and it grew much faster than
the diagram: 120 labelled arrows across twenty lanes took 1.4 s, 240 took 23 s, of which 20 s were the
evening. (Here and below: Node.js 22 on four cores, the time of the layout alone, the best of two to
four runs; runs of one build differ by up to 30%.) A long name was slow by a constant. The causes:

1. The slide (DD-136) moves one stretch at a time, and after each move it asks again for every move
   that it could make. Nearly all of these are moves that the labels refused before, and nothing near
   them has changed. Each question made an index of all steps, labels and lines of the drawing anew.
   For the 240 arrows that were 26,300 questions for 118 moves.
2. For each label every place along its whole line was made, priced and sorted, though most labels
   take a place near the start of their line, and a line is as long as the drawing is large. Some
   places were held against the lines although the answer was known.
3. Balancing the lines of a name fills them at up to 13 widths, and each filling measured every word
   again: a text of 3,000 words was measured 83,000 times.

**Decision**: Each of these is worked out once. What comes out is the same, to the byte.

1. **A refusal of the labels is kept while what it was read from stands** (`slide` in
   `routeslide.ts`). Whoever answers for the labels enters in the move (`Slid.seen`) every place that
   was asked about, with the room around it that the questions reach, and every arrow whose line was
   read as a whole. The slide keeps a refused move with these and does not ask for it again. A move
   that is made, and one that is taken back, forgets the refusals that hold one of its arrows or a
   place that it changed: the way of the stretch between its two tracks, and the places before and
   after of the labels that it moved. A refusal of which nothing was entered is not kept. Whether a
   stretch is free of steps and lines is asked every time, as before.
2. **The ground of a drawing is kept while the drawing stands** (`labelsAfterSlide` in `labels.ts`):
   the steps and labels by the cells they lie in, the lines by their tracks. For a move only the
   tracks of the lines that moved are made again; the labels that left their places and those that
   have a new one are held beside the kept ground, which is not written to after it is made. It is
   found by the drawing itself, so a move that is taken back finds the ground of the drawing before,
   and it is made again for other steps or sizes.
3. **The places of a label are made as far along its line as they are asked for** (`placesAlong` in
   the new `labelplaces.ts`): in bands of the way along the route, 200 px first and each band four
   times as far as the one before. A band is sorted as the whole list is, and holds every place that
   costs less than its end, so the bands in a row are the start of the list. The places by a shared
   stretch cost more than all others and are made only when the others are used up. Two tests of a
   place are left out because their answer is known to be no: beside a line by a shared stretch
   another line runs nearer than the first look lets one come, and on the line the second look would
   ask what the first has asked. The first holds only while the margin of the first look is wider
   than the room in which a stretch counts as shared; the code asks that of its two constants.
4. **The words of a name are measured once** (`measuredOnce` in `wrap.ts`), where each of them fits a
   line: sums from the start of the text tell where a line ends at any width. A sum that comes nearer
   to the limit than rounding could be off (a millionth of an em, more for a very long text) does not
   decide: that line is measured from its start, as before, so a line that its words fill exactly
   breaks where it broke. A text with a word wider than a line is filled as before.

**Consequences**: The times of the layout, in ms, before and after:

| Input | Before | After |
|---|---|---|
| 120 labelled arrows across 5 / 10 / 20 / 40 lanes | 730 / 880 / 1,440 / 2,270 | 330 / 480 / 740 / 1,210 |
| 240 labelled arrows across 20 lanes | 22,900 | 3,020 |
| A decision with 60 / 120 / 240 labelled arrows | 100 / 350 / 1,470 | 75 / 220 / 940 |
| A name of 130,000 words: a step / a lane / a decision | 310 / 1,140 / 1,610 | 100 / 420 / 520 |
| 1110 steps and 2121 arrows (`examples/large/machine.swim`) | 3,640 | 3,580 |
| 200 arrows in no order between 150 steps | 1,420 | 1,380 |

- For the same 118 moves of the 240 arrows the slide asks the labels 1,366 times, not 26,300; for
  the 40 moves of the 120 arrows 322 times, not 1,400. A text is measured twice for each word, not
  27 times.
- The last two rows are the same within what runs differ by: their time is the router's search, which
  is not touched. The passes and the work of every input above are what they were (DD-091).
- What is left for many labelled arrows is mostly labels that have no clear place: they still go
  through all their places.
- `Slid` has one more field, which a function that answers for the labels may leave alone. One that
  enters less than it read from would have its refusals kept too long: what must be entered is
  written at `Seen`.
- A kept ground lives as long as its drawing, a kept refusal as long as one slide.

**Alternatives considered**:
- *A faster question alone* (the kept ground without the kept refusals). The questions still grow
  much faster than the moves: 1,400 for 40 moves, 26,300 for 118.
- *Taking the lines that moved out of the kept tracks one by one.* Slower where many arrows move
  together than making their tracks again.
- *Keeping the places of a label from one look to the next move of the slide.* The shared stretches of
  a line change with the lines around it; the places are made for one label on the lines as they are.
- *A bound in milliseconds in the tests.* A bound that a slow machine passes holds little; the tests
  count questions, places and measurings.
- *Fewer steps in the router's search.* Any such change alters the work that decides passes and limits
  (DD-091), and so drawings. Not here.

**Verification**:
- `test/slide.test.js`: a refusal is asked for again where nothing is told of it, stands while no
  line moves in its places or of its arrows, and is forgotten when one does, also at a place that
  the way of the line only touches; for 80 labelled arrows the slide with kept refusals gives the
  lines and labels of the slide that asks every time, and of the layout, with at most six questions
  for each line that moved (asking every time takes five times as many there).
- `test/slide.test.js`, of the kept ground: a drawing that was asked about is held against other
  steps when they are given; an answer changes nothing, so the same question has the same answer;
  and an answer tells the way of the stretch, the places asked about, and the arrows.
- `test/labelplaces.test.js`: for 180 seeded lines with shared stretches the places made as they are
  asked for are those of the whole list, place by place; for the first place of a line of 4,000 px
  fewer than 100 places are made; `someAlong` asks them one at a time.
- `test/wrap.test.js`: 900 seeded texts of Latin, Cyrillic and Japanese words, about half of them at
  the width of some of their words in a row, which fill a line exactly, have the lines of a plain filling written in the test; a text
  of 3,000 words is measured at most six times for each word.
- The fingerprints of seeded drawings (`test/fingerprints.test.js` and the heavy tier, DD-091) and
  the examples with the large one are unchanged. Against the build of 0.4.1, byte for byte: 456
  drawings of seeded and dense labelled diagrams in four settings, and the lines of 60,000 random
  texts, 23,496 of them at a width that some words fill exactly: none differs.
- The bounds of `test/slowinput.test.js` are as they were.

**Implementation**: `src/routeslide.ts` (`Seen`, `slide`), `src/labels.ts` (`labelsAfterSlide`,
`groundsKept`, `tracksAfter`, `firstPlain`), `src/labelplaces.ts` (new: the places of a label and
their order, moved from `labels.ts`, and `placesAlong`), `src/wrap.ts` (`measuredOnce`, `narrowest`).
