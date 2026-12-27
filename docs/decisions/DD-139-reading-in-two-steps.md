# DD-139: Reading in Two Steps

**Status**: Current

**Question**: One function of over 600 lines took each line apart, looked up lanes and ids, and tied
the steps together, all at once, and started again from the first line for a text with ids or with
steps across lanes. Whoever changed one of these had to hold all of them in mind, and the check took
lines apart a second time, since the reader kept nothing of them. What form stands between the text
and the content?

**Decision**:
1. **The statements as written.** Step one (`statementsOf`) turns the text into them; step two
   (`contentOf`) turns them into the content, the places, and the errors, and never sees the text. They
   are plain data that a person can write by hand: thirteen kinds, each with its line and the columns of
   its pieces, which errors and edits need. A line that is no statement is one of the kind `fault`, so
   nothing is left out and step one never throws.
2. **What each step may know.** Step one knows the shape of the text only: whether this is the first
   statement, whether the line above ends with an arrow, whether a list is open. A flow over
   several lines and a list with its members are each one statement. No lane is looked up and no step
   tied. Step two walks down once and settles what each reference means, given the lanes and the
   `ids` line above it; then it ties the steps, whose ids and lanes may be named further down.
3. **A reference holds both of its readings.** `S：Pack` is "Pack" in the lane S where S is defined
   above, and else a name. `S+L: Load` and `S@5: Load` are alike. Step one cannot know which, but there are only ever
   two: taken apart (`lanes`, `id`, `name`), or the whole text as a name (`whole`). `whole` is there
   only where there is a choice, and one rule in step two chooses (`holds`).
4. **A fault may hang on the same rule.** `otherwise` is what a link line or a step alone is where its
   parts do not hold: always a fault, never another statement. `unless` is told where a line below
   an arrow turns out to be a link; `needs` where the first member of a list without a step before
   it names no lane.
5. **Words come last.** A fault is a key, what fills its message, and a place; a hint is a key too. One
   function puts them into the language asked for.
6. **Which fault is told first stays**: what stands above the first fault is tied before that fault is
   told, so a fault of the steps above it wins; in a text with an `ids` line, whose names may stand further
   down, the fault is told at once. Plain order of the text would be simpler to say, but it would
   change what users see.
7. **The check takes the statements.** `readSource` hands them out (`written`) with the content and
   the places. From them the check has every arrow with its label and its place, and where each comment
   begins. What a comment holds is no part of a statement, so whether an arrow is in it is asked of its text, by
   `arrowBehind` in `statements.ts`, beside the patterns of the arrows.

**What stays**: `ParseResult`, `SourceLocations`, the places of the references, every message, and the
public functions. One finding points elsewhere: a decision's arrow without a label could be shown at an
arrow in the text of a note, where a step further to the right stood on the line below; that text is no arrow.

**Limits**:
- `whole`, `otherwise`, `unless`, and `needs` hardly ever appear, and exist only because a colon in full
  width, a "+", and an "@" may belong to a name. A notation without that freedom would need none.
- For a text with faults step one reads on to the end, where the reader used to stop at the first.
  The time grows with the length of the text all the same (DD-073).

**Not done**:
- The statements are not offered at the entrance: a second public form would have to stay as it is for
  years. An editor could use them for a text that is half typed; the form is ready for it.
- Only the first error is told. Step one has all of its faults, but those that follow from another one
  must be held back in step two first, and the entrance has no place for a list of errors.
- The check looks at the raw line for four things more ([TODO.md](../TODO.md)): the place of a phase's name,
  the place of a label inside its arrow, whether an arrow ends in "---", and whether a line begins with a
  space. The statements know all four, and better: they differ next to a control character, behind "＜" in full
  width, and for "ーーー". Taking them would change findings and fixes, so it is a change of its own.

**Alternatives considered**:
- Lanes and ids collected in a pass of their own before the lines are read → they count only below the
  place where they stand, so the pass would have to say from which line on each of them holds
- Only one reading in the form, and a flag that it may be wrong → step two would have to take the text
  apart again, with the patterns of step one
- Each line a statement of its own, joined in step two → inside a list and below an arrow a line has
  another meaning ("phase P" is a step there), so step two would read text

**Implementation**: the forms, the patterns, and step one in `src/statements.ts`; step two in
`src/parser.ts`, the messages in `src/parserwords.ts` ([DD-149](DD-149-the-words-in-files-of-their-own.md)). `test/statements.test.js` holds the forms: statements written by hand, both ways, and a copy
as JSON between the steps for every sample and for damaged texts. `test/reading.test.js` holds what is
read and refused, and `test/check.test.js` what the check takes from the statements.

**Note, 2026-12-27**: the last point under "Not done" is done, and its task is no longer in TODO.md: the check
takes the place of a phase's name and of a label, the heads of an arrow, and where the content of a line begins
from the statements. A line that begins with a control character counts as indented, since one is read as a
space. The raw text is still read in two places beside them: a line that begins with a blank is indented
whatever follows, and an arrow that comes without the place of its label is searched for the label.
