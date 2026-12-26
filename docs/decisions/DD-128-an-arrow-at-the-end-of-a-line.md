# DD-128: An Arrow at the End of a Line Goes on With the Next

**Status**: Current.

**Question**: A long chain is one long line. How can it be written over several, without a
text that is valid today changing its meaning?

**Decision**:
1. **A line that ends with an arrow goes on with the next line**, exactly as if both were
   written on one. Every arrow does, with or without a label, before spaces or a comment.
   It was the error "Missing node before or after an arrow", so nothing valid changes. The
   lane is carried over as on one line; the indentation is free (two blanks in the documents).
2. **A line that begins with an arrow stays an error**, and its message says to put the
   arrow at the end of the line above. Two such lines under a decision would read as two
   answers of it, while a plain continuation makes one chain of them.
3. **Between the two lines only comment lines**: they mean nothing anywhere else, and a
   step in the middle of a chain can be commented out. **A blank line and the end of the
   text are errors**: most often a statement not finished, and the next paragraph would
   become part of it without a word.
4. **A line of another kind after the arrow is an error** at the arrow, which quotes the
   line: the first line's words, a lane, `title`, `phase`, `group`, `note`, `mark`,
   `link`, `legend`, `}`, a code fence, a comment of another notation (`//`, `%%`). On one line
   `S: A --> phase Two` is a step named "phase Two", but on a line of its own it is far more
   likely a phase. The step is written with its lane, `S: phase Two`. `Plan ==> W: Pack` is a step and a thick arrow there,
   not a lane "Plan".
5. **Lists**: `{` may stand on the line after the arrow, and `} -->` goes on, as both have one
   meaning only. **A member does not go on**: every line of a list is a member, and with an
   arrow left at the end of one, going on would join two of them without a word. The
   message names both ways out. This can be loosened later without changing a valid text;
   the other way round it could not.
6. **What only looks like an arrow stays a name**: `S: A ->`, `S: A →`, and `S: A ーーー` at the
   very end of a line are steps today and valid, so they stay (`ーーー` is an arrow only
   between spaces, DD-065; with a space behind it the line was an error and now goes on).

**Everything that goes by lines**: a step, an arrow, and a finding are where they are written.
The parser gives the check the places of the arrows at line ends (`readSource`, internal),
since a text that only ends like an arrow (a note, a lane's name) must not be taken for one;
the fixes that move a label into the arrow, or change one answer, edit the line above. In
VS Code, completion at the start of such a line offers the lanes and the steps of the lane
carried over and no line keywords; the outline cuts off an arrow whose step is not written yet
instead of leaving out its line. The highlighting needed no change.

**A line that is not indented**: a line cut by accident after its
arrow, above a line that is a statement of its own, was an error and is now a valid drawing
with another arrow. The documents indent what goes on; a line cut by accident is followed by
one that is not. So the check warns (`unindented-line`) at a line that goes on with a statement
and begins in the first column. The message quotes both lines (their numbers would be
wrong in a block of a Markdown file) and names both ways out, and a
fix indents the line by two blanks; it is not a preferred one, as either may be meant. What
the text means stays.
- Comment lines between change nothing: the line that goes on counts, not the comment's own
  indentation.
- `{` on the next line is held to the same rule: a list without a step before it also begins a
  statement of its own. Only the `{` is indented; the members and the `}` stand as they like.
- After `} -->` the same: the `}` belongs in the first column, the line below its arrow does not.
- Every such line of a statement gets its own warning, as each may be the cut.

**Checked**: the build before this change and this one read 43 samples and 600 seeded texts to the same
result, places, and findings. Breaking them after each arrow alone (up to about 40 of a large
text), all at once with and without comments between, and at random halves made 13,318 texts
that parse as the whole one does, with every step, arrow, and lane at its place; 3,889
drawings (both orientations but for the large sample, single breaks sampled) are byte for byte the same, 49,453
findings stand at the same places, and 21,143 fixes lead to the same diagram. 42 broken
texts were refused under point 4 (names such as "x=y" without their lane), and 169 arrows of
list members under point 5.

**Alternatives considered**:
- A line that begins with an arrow as the continuation → see 2
- A mark for going on (`\`) → one more sign to learn, where the arrow says it already
- Going on over blank lines → an unfinished line takes the next paragraph
- Reading a line of another kind as a step, as on one line → a phase or a lane is lost silently

**Implementation**: `readStatement`, `nextLine`, and `noStep` in `parser.ts`; `standsBetween` in
`check.ts`; `continuedAt` in `vscode/swim.mjs`. Tests: `test/continued.test.js`, with
`test/broken.js`, which breaks a text and finds each place again; `test/grammar.test.js`.
