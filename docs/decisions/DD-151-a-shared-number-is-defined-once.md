# DD-151: A Number That Two Parts Must Agree On Is Defined Once

**Status**: Current.

**Question**: The layout keeps room that the drawing fills: the lines of a note, the length of an arrowhead
that hides the line under it, the inset of a phase's title, the thickness of the rule of a heading, the room
of an icon. Where `metrics.ts` or `labelsizes.ts` and `renderer.ts` each wrote such a number, the two copies
agreed by luck: changing one of them leaves too little or too much room, and nothing says so.

**Decision**: A number that two parts must agree on has one name and one definition, in the sizes
(`metrics.ts`, `labelsizes.ts`), which the drawing may use (`test/parts.json`, DD-138). Both use the name.
Where both derive the same value from the font sizes, one function of the sizes gives it to both
(`noteSpacing`), so that they also round alike.

**How one is added**: a number that the drawing needs and the layout makes room for is exported from the
file of the sizes that keeps the room, with a comment that says what it is, and the renderer imports it. Two
numbers of the same value and different meaning keep their own names. A number that only the drawing needs
stays in the drawing.

**Limits**:
- A test (`test/renderer.test.js`) holds the drawing to the length of an arrowhead and the line height of a
  note; the other shared numbers are held by the import alone.
- The head of a thick line is longer than `HEAD_LENGTH`, and the sizes do not know its length.

**Alternatives considered**:
- A file of shared numbers → the sizes already are what both parts may use, and a number belongs beside what
  is worked out with it

**Implementation**: `noteSpacing`, `DEFAULT_FONT_SIZE`, `LINE_HEIGHT_RATIO`, `HEADING_RULE`,
`PHASE_PADDING`, `SUBPROCESS_SIDE`, and `EVENT_ICON_ROOM` in `src/metrics.ts`; `HEAD_LENGTH` in
`src/labelsizes.ts`; `src/renderer.ts`.
