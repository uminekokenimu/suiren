# DD-078: Notes on Steps

**Status**: Current. Follows DD-058 (finding 9) and DD-076: the third of the
swimlane features.

**Problem**: A step's name says what is done. What a reader needs at that step had no
place: a deadline, the system or form used, what to bring to a counter, the amount that
decides who signs. It went into the name (`転入届の受付（転出証明書、本人確認書類）`),
which made the name long, wrapped the box to four lines, and made the step harder to
find and to name again; or it went into the text around the picture, away from the
step. The move to a new town (DD-074) and the approval through many ranks were the
samples that missed it most.

**Decision**:
1. **A line `note LANE: Step = Text` adds a paragraph to the step's note.** The
   reference is read as the reference of a `link` line: shape markers may be written
   or left out, it declares the step if it is written nowhere else, it is a mention
   (`SourceLocations.mentions`, so a rename in the editor changes it), and the step
   belongs to the phase of the line where it is first written, as with `link`.
   Full-width `＝` and `：` are read as for `link` (DD-065).
2. **The text begins at the first equals sign that stands between whitespace** (half
   or full width); if there is none, at the first equals sign (`noteParts`, in one pass,
   DD-073). A name may hold `=` inside a word (`note S: Set x=1 = see the manual`), and
   Japanese typed without spaces works (`note A: 受付＝3営業日以内`). A name with
   ` = ` in it cannot take a note; DSL.md says so.
3. **Several `note` lines for one step are paragraphs, in the order written**; the same
   text written twice for one step is kept once (`Node.notes`).
4. **Drawn inside the step, under its name**: a hairline as wide as the text block
   (0.75 px, the color of the text, `suiren-note-rule`), then the paragraphs in the size
   of arrow labels (`labelFontSize`), regular weight, each wrapped about as wide in px
   as names (`wrapEm × fontSize / labelFontSize`), with a gap of 5 px (at font size 14)
   above and below the hairline and between two paragraphs. Name and note are centered
   as one block. The step grows by the note's height in every shape; a pill also keeps
   the corners of a tall block, with a margin, inside its round ends. On a start or an
   end the note and the hairline are light on the dark fill, like the name; on a linked
   step the note keeps the text color and no underline.
5. **The layout gives the renderer what it draws** (`PositionedNode.notes`, the raw
   paragraphs; `noteLines`, the wrapped lines of each paragraph; `textWidth`, the width
   of the block); the renderer derives the line height and the gaps from the font sizes
   as `metrics.ts` does. Fitting a width (`maxWidth`) wraps notes narrower with the names.
6. **Errors**, typed with line and column: no equals sign, no text after it, a lone
   `note`, and a note for a fork/join bar (a bar shows no text) wherever the bar's shape
   is written, reported at the note line. A line with an arrow before the text is no
   note line: it has the error of any flow line that begins with an unknown word. The
   text itself may hold anything, arrows included; ` # ` starts a comment as elsewhere.
7. **Elsewhere**: notes go through the escaping of names (DD-059); the description for
   screen readers carries the note of each step ("Note: …" / 「注記：…」); the automatic
   theme and forced colors have rules for the note and the hairline; VS Code highlights
   the line (the keyword, the lane, the text), completes the word and, after it, the
   lanes and steps as after `link`, offers nothing in the text, and renames through the
   mentions; the visual check measures notes and the hairline against their shapes in
   Chromium, also in wide fonts.
8. **What stays as it was**: before `=` or `:` the word is a lane's alias (`note =
   Notes`, `note: Step`), and a line inside a list is a member, also one that begins
   with the word. Before this decision every line that is now a note line was an
   error, so no valid diagram changes its meaning; a diagram without note lines is
   drawn byte for byte as before.

**Alternatives considered**:
- A box beside the step with a dotted line to it, as UML and BPMN annotations are drawn
  → it needs room in the lane beside the step, which lanes do not have where steps
  stand on the lane's line, and it is a new obstacle for the router and the labels; the
  note inside the step needs neither
- Text typed into the name, as before → the name becomes long and is wrapped with it,
  the step is harder to find and to write again (the name is its identity), and the
  difference between what is done and what is needed is lost
- The text after the last equals sign, as for `link` → the text of a note is a
  sentence and may hold `=`; the target of a link is one word
- The text after the first equals sign → a name with `x=1` could not take a note,
  while ` = ` inside a name is rare
- A note per step only once, with `\n` for paragraphs → several lines can be added and
  removed one by one, and the source stays one statement per line
- Notes in a tooltip only → not in print, not in a PDF, not on GitHub
- Notes in the same font size as names → a step with a note would look like a step
  with a long name; the smaller size says that it is secondary
- A hairline only in rectangles → one look is the aim; a line as wide as the
  text lies inside every shape, the diamond included, since the text block fits it
- A finding of the check for a note that names a step written nowhere else → the
  findings that exist already catch it: a misspelled name is a name written two ways,
  and a step without arrows is a loose end

**Rationale**: A note belongs to one step, so it is written on a line that names the
step, as a link is, and drawn inside the step, where the reader looks. The name stays
short and stays the step's identity; the note can be added, changed, and removed as a
line of its own. The cost is the size of the step, and a decision pays most: a diamond
holds text only around its middle, so a note of one line makes it about twice as wide
as the note and twice as high as before (in `business/ringi` the approval 課長承認 is
306 × 102 px with its note of 144 px, and 132 × 50 px without). The note of a decision
wraps as wide as any other; a narrower wrap, as the name of a decision gets, would
trade width for height and was not tried. Where room matters, the note goes to the
step before or after the decision; DSL.md says so.

**Verification**: 59 changes made on purpose to the built code of notes (the parser's
keyword and `noteParts`, the errors and their columns, the sizes, the drawing, the
colors, the description, the editor's completion), counting the words `note` and
`mark` share, are each noticed by a test; four more to the visual check's measure of
notes and hairlines (a line too long, a line moved out, the note of a pill, a hairline
too wide) are reported by its self-test. The first run left five unnoticed: the
full-width colon after the word and spaces (`note ：受付` is a step of the lane `note`),
the first of two lines of a bar's note being the place of the error, a note on a bar
in a parse result made by hand, and no completion in a note's text after a space each
got a test; the wrap width in the key of the cache of a note's lines could not be told
from its absence (the cache lives for one pass, at one wrap width) and was removed. On
random diagrams with notes, marks, and numbers (8 seeds under 3 option sets in the fast
tier, 80 under 4 in the heavy tier, hostile notes among them, and 116 damaged sources)
no invariant breaks: the text block lies inside its step, a paragraph of lines per
note line. The four samples with the new lines change only in themselves; every other
drawing is the same byte for byte.
