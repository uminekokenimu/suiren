# DD-084: Lines of Other Notations Read as Something Else

**Status**: Current. Part of option A1 of DD-054.

**Problem**: While writing DD-083, three lines that people and models used to other
notations write turned out to be read by suiren as something else entirely, and the
check said nothing of the cause (frame: `C = Customer`, `S = Sales`, `W = Warehouse`):

| Written | Read as | Said before |
|---------|---------|-------------|
| `C => S: Order`, `C` no lane yet | a lane `C` named `> S: Order` | `empty-lane` at most |
| the same, `C` a lane | error `Duplicate lane alias 'C'` | no hint |
| `S: Ship <-- W: Pick --> C: ((Done))` | one two-way arrow from `Ship` to `Done` labeled `W: Pick` | `empty-lane` for W at most |
| `S: Receive -- W: Pick --> C: ((Done))` | one arrow from `Receive` to `Done` labeled `W: Pick` | the same |
| `C: (Order) --> S` (the step's name forgotten) | a step `S` in lane C | note `no-way-out` |

DD-083's warnings did not catch the second and third rows: the text is no name at
all but the label of an arrow, or the definition of a lane.

**Decision**: The parser reads every source as before (DD-065): a diagram that drew
yesterday draws today. The first three become warnings of the check (`check.ts`); the parser
changes only one message, on a path that already fails.

1. **A lane named like the rest of an arrow: warning `looks-like-arrow`**: a lane whose
   name begins with `>` (`C => …`) or `=>` (`C ==> …`), then a defined lane's alias and
   a colon (`> S: Order`). At the lane's definition, with no steps (`nodes: []`). The
   message says that the line is read as the definition of a lane, that `=>` is no
   arrow, and how the line is written: `A step is written C: Name, and an arrow is -->
   between two steps: C: Name --> S: Order`. No fix: the step of C has no name yet,
   and what `S: Order` was meant to be is a guess. The lane is often empty too: this
   finding stands before `empty-lane`, which says less. Guards, and why: `B = > 1M
   yen`, `B = >= 5`, `B = > S`, `B = > X: y` where X is no lane, and `B = Sales > S:
   Order` say nothing, since a name may begin with `>` or hold it, and only a defined
   alias with a colon right after the arrow makes the line a step of that lane.
   In the parser, `Duplicate lane alias 'C'` gets a hint in parentheses, in the style
   of DD-083, when the repeated line's name begins with `>` or `=>` and an alias and
   a colon follow: `('=>' is no arrow; an arrow is '-->' between two steps, each with
   its lane: 'C: Order --> S: Receive')`. A plain duplicate keeps its message, also one
   whose name begins with `>` (`C = > 10`); type, line, column, and `details` stay.
2. **A label that reads like a step: warning, new kind `looks-like-step`**: an arrow
   whose label begins with a defined lane's alias, a colon (half or full width), and a
   name (`W: Pick`). At the arrow in the source: on a line where both steps stand next
   to each other, the arrow between them with that label (DD-083 finds an arrow
   without a label the same way, and both now share `arrowBetween()`); else the first
   mention of the arrow's first step (an arrow into a list). `nodes: [from, to]`. The
   message names the label and the two steps and says what is meant:
   - a two-way arrow (`<--W: Pick-->`): arrows are written from the step they leave,
     so `write W: Pick --> S: Ship and W: Pick --> C: Done` (with the arrow of the
     line's style);
   - the others: `'--' before it is no arrow of its own; write S: Receive --> W: Pick
     --> C: Done, or --- for a line without a head` (`..` and `==` for the dotted and
     thick styles, and `---` after the step where the line had no head).
   The fix gives the beginning of the arrow its head (`-- W: Pick -->` becomes `-->
   W: Pick -->`), only where that is certainly right: an arrow with one head at its
   end, found at its place, and a fixed source in which the finding is gone and fewer
   warnings stand than before (the label's lane was often empty). There is none for a
   two-way arrow (two arrows from the middle step), a line without a head (an arrow or
   a line before the step?), an arrow into a list (no place), a label written twice
   (one fix would leave the finding), or a step that would then look like another one
   (`similar-names`) or have two shapes (no parse).
   Guards, and why: a label `Yes: go` where `Yes` is no lane (a label may hold a
   colon), a label that is an alias alone (`S`) or `S:` with nothing after (no step's
   name), and labels with a colon elsewhere (`at 10:30`, `x W: Pick`) say nothing.
3. **A step named like a lane: warning `looks-like-lane`** (the kind that an alias
   typed in full width has): a step whose whole name is a defined lane's alias, in
   every place it is written without its lane (`--> S`, or a member of a list written
   without one). The message: `'S' in lane C is a step of lane C named like lane S:
   written without a lane, a step takes the lane before it; a step of lane S is
   written S: Name`. Written with its lane once (`C: S`), the step is named on purpose
   and nothing is said. No fix: the name is missing. The loose end of such a step
   offers no fix of its own (as for the other looks-like findings), since marking `S`
   as an end would hide the mistake.

The guide (`docs/llms.txt`) follows: its list of kinds gains `looks-like-step`, and
three rows join its table of mistakes: `C: (Order) -- S: Pick --> W: ((Ship))` (the
warning `looks-like-step`, `<--` too), `C: (Order) --> S` (`looks-like-lane`), and
the line of a sequence diagram, `C -> S: Order` (an error since DD-083; `C => S:
Order` too). It stays under its budget of 15,000 characters (14,919).

4. **An arrow behind a `#`: note, new kind `arrow-in-comment`** (added 2026-12-25): of
   `A: Ticket # 42 --> B: Fix` only `Ticket` is drawn, since a `#` between spaces begins a
   comment. Noted is a comment that stands after content on its line and holds an arrow,
   in any form the parser reads; a line without a head (`---`) counts only between two
   texts, since `# --- the end ---` is a rule drawn with dashes. A line that is a comment from its
   start is never noted: that is how a statement is switched off. Every kind of line
   counts, titles, phases, and definitions too, whose text is cut in the same way. The note
   is at the `#`, quotes what is not read, and says how `#` stays (`#42`) and where a comment
   that is meant goes (a line of its own). The fix takes the blanks after the `#` out, and is
   offered only where that gives an arrow back, the step before the `#` is written nowhere
   else (its name changes with the fix), the line does not go on with the next one, and
   no warning is new. It is never `preferred`, since the comment may be one. A note and no
   warning, unlike the three above: the text is a valid comment, and one that mentions an
   arrow (`# was --> C: Bill`) must not fail a build. None of the samples and of the diagrams in
   the documents gets it (55 texts that parse, held by a test).

**Measured** (before the rules were settled): on the 40 samples in
`examples/**/*.swim` and the 24 `swimlane` blocks of `docs/COOKBOOK.md`, `README.md`,
`CONTRIBUTING.md`, `examples/markdown/README.md`, and `docs/llms.txt`, the three rules
find nothing. On 1,200 random diagrams (`richDiagram`, seeds 1 to 300, plain, hostile,
with phases and records, with notes and marks) they find nothing either; that says
little, since the generator writes none of these forms: none of its 8,116 labels holds
a colon, no lane name begins with `>`, and its aliases (`L1`, `lane_0`) are never the
name of a step. The property test of the fixes therefore adds the wrong lines itself.
DD-083 held four names silent that are in fact arrows with such a label (`tail--B: x
--> B: (入荷)` is an arrow from `tail` labeled `B: x`); they now get `looks-like-step`,
which is what was meant, and its test says so.

**What the tests hold**:
- `test/check.test.js`: each finding on its wrong form with its line, column, and
  message (both arrows, each line style, a full-width colon, `C ==>`, a lane name
  that ends at the colon, a member of a list, the arrow between the same two steps on
  another line, the fall back into a list); every guard saying nothing; the fix as
  text for each line style and on the line of the labeled arrow, and each case
  without one; no fix for the lane, the step named like a lane, or its loose end, and
  the loose end's fix where the step is written with its lane. The property that
  every fix parses, resolves its finding, and adds no warning runs over 40 random
  diagrams with four more wrong lines each, which are each found every time, and the
  new fix appears among them. The samples hold nothing but loose ends.
- `test/parser.test.js`: the hint of a duplicate alias for `=>`, `==>`, and without
  spaces, with type, line, column, and `details`; plain duplicates without one.
- `test/cli.test.js`: the help text names the new findings; `suiren check --json`
  reports them.
- `test/llms.test.js`: the new rows and the list of kinds, as before.

**Alternatives considered**:
- Changing the parser so that `C => …` is an error → it would break a diagram with a
  lane really named `> …`, and a diagram that drew yesterday must draw today (DD-065).
- Reading `--W: Pick-->` as two arrows → the same: a label with a colon after a word
  that is a lane's alias is rare but legal.
- A note instead of a warning → each of the three changes what the drawing shows (a
  lane too many, a step missing, a step in the wrong lane); a note would let `suiren
  check` pass on a drawing that is wrong.
- A fix for the two-way arrow (two lines from the middle step) → which way the
  arrows go is the author's, and a wrong fix applied without asking is worse than
  none (DD-083).
- Flagging every lane name that begins with `>` → `> 1M yen` and `>= 5` are names.

**Rationale**: The three lines are not names that hold syntax but syntax read as
other syntax, so nothing in a name gives them away; only the parts of the parse
result that they produce (a lane named `> S: …`, a label `W: …`, a step named `S`) do.
Each rule keeps the guard that made DD-065 and DD-083 safe, a defined lane's alias
where the line was meant to name a lane, and the measured count of false alarms on
every real diagram is zero.

**Verification**: 47 changes made on purpose to the built code, the guide, and the help
text, each run against the tests it aims at: 46 seen failing and then undone, 10 to the
lane (its pattern's parts, the guard of a defined alias, the message, the order before
`empty-lane`, `nodes: []`, the guard in `checkFixes`), 14 to the label (its pattern's
parts, the guard, both messages, the line style, the place and its fall back, the
search of the labeled arrow and of the arrow without a label), 9 to the fix (each
condition, the column, the head, the count of warnings, the finding that stays, the
preferred mark), 5 to the step named like a lane (each condition, the message, the
loose end's fix), 3 to the hint of the parser, 4 to the guide, and 1 to the help text.
The one that no test could tell was a fall back of the fix for a finding that points to
a step: the check of the fixed source refuses such an edit anyway, and the fall back was
removed.
