# DD-083: Hints for the Mistakes of Other Notations

**Status**: Current. Part of option A1 of DD-054, chosen on
2026-11-21 after the guide for language models (DD-082) showed the gap.

**Problem**: Writing `docs/llms.txt` showed 14 wrong forms, written by people and
models used to Mermaid or PlantUML, that suiren answered badly. Three said nothing:
`S: {Paid?}` (a plain step with braces), `S: Check[x]` (Mermaid's node with its id),
and a decision's arrow without a label. Five showed only as a loose end, the note
`no-way-in` or `no-way-out`, which says nothing of the cause: `C: [Start]`, `S: Ship
<-- W: Pick`, and a bare `--`, `...`, or `===` between two steps (the rest of the line
became one name). Six were errors that said only `Invalid syntax: '…'`: `lane B:
Billing`, `participant Billing`, `flowchart TD`, `swimlane LR`, a code fence, and `C ->
S: Order`.

**Decision**:

1. **Shapes of other notations in a name: warning `looks-like-shape`** (`check.ts`,
   the kind that full-width brackets have, DD-065):
   - a plain step whose whole name is in braces, `{Paid?}` or `{{Paid?}}`: "braces
     make no decision; for a decision write `<Paid?>`"; the fix writes `<Paid?>`;
   - a plain step whose whole name is in square brackets and is none of suiren's
     shapes, `[Start]`, and a start or an end whose name is so wrapped (Mermaid's
     stadium `([Start])`, which suiren reads as a start named `[Start]`): the fix
     writes the name without the brackets, the start or end kept;
   - Mermaid's node with its id: an ASCII identifier directly followed by a bracketed
     label that runs to the end of the name, opened by `[`, `{`, `((`, `([`, `[(`,
     `[[`, `[/`, or `{{` (`Check[Check stock]`, `B{In stock?}`, `A([Start])`,
     `D((End))`, `E[(Stock)]`). The message says that the id is part of the name and
     gives the step as suiren writes it: the label alone in the shape that the
     brackets mean (`{x}` and `{{x}}` a decision, `([x])` a start, `((x))` an end,
     `[(x)]` a data store, `[[x]]` a subprocess, `[/x/]` a document, `[x]` a plain
     step). The fix writes that form, only where it parses as one step that holds no
     such shape itself (`X[{y}]` gets none).
   Guards: a single round bracket is a name (`f(x)`, `render(source)`, `検品(全数)`,
   `Review (optional)`), so is a space before the bracket (`Array [0]`), a label that
   holds a bracket of its own kind (`a[0] and b[1]`, `[x] and [y]`), and empty
   brackets.
2. **Lines of other notations before a lane: warning `looks-like-arrow`**, with the
   guard that `->` has had since DD-065 (the text stands right before a defined
   lane's alias and a colon):
   - an arrow that points back, `<--`, `<-`, `<==`, `<..`, `←`: arrows are written
     from the step they leave, and the message gives the line turned round (`write
     W: Pick --> S: Ship`). The fix turns it round only where that is certainly
     right: the one arrow in the name of a plain step written once, last on its line
     (a comment may follow); the name keeps what stands before the arrow, and the
     arrow goes on a line of its own below with the same indent and line end. The
     fixed source must parse, and have no arrow but those of before (the step under
     its own name) and at most the one turned round; inside a list, for one, the new
     line would be a member with arrows of its own, and there is no fix;
   - between spaces, a line without a head or of another length: `--`, `-.-`, `==`,
     `===`, `..`, `...`, and Mermaid's dotted `-.->`. The message and the fix name the
     nearest arrow of suiren: `---` for a line without a head (`--`, `-.-`; "or -->
     for an arrow"), `==>` for `==` and `===` and `..>` for `..` and `...` (each "or
     --- for a line without a head"), `..>` for `-.->`. The message that `->` had
     (always `write -->`) now names the nearest arrow too: `==>` for `=>` and `⇒`.
   - an arrow before a lane is found also when an arrow before a word that is no
     lane stands before it in the name (the first such arrow decided before).
   Guards: `--` inside a word (`Pre--check`) or at its end (`x-- B: y`), an ellipsis
   at the end of a word (`Wait...`, `Wait.. B: y`), `A -- B` where `B` is no lane,
   and every valid form (`---`, `<-->`, `<..>`, `<==>`, labeled arrows) say nothing.
3. **A decision's arrow without a label: note, new kind `unlabeled-branch`**: each
   arrow out of a step of type decision that has no label, except a line without a
   head (`---`, a record). A **note**, not a warning: many people label only the "no"
   and leave the main path bare, and a warning would fail `suiren check` for a habit;
   it is worth a look. The message names the decision and the step the arrow leads to
   and says to write the answer inside the arrow (`--yes-->`). It points to the arrow
   on the line where both steps stand next to each other with an arrow without a
   label between them (from the places of the mentions and the arrows of that line,
   without a change to `locate()`), else to the decision's first mention (an arrow
   into a list). No fix: the label is the author's.
4. **Errors that said only "Invalid syntax" get a hint** (`parser.ts`): the message
   keeps its beginning, `Invalid syntax: '<line>'`, and the hint follows in
   parentheses; type, line, column, and `details` are as they were. The hints:
   - a lane of another notation (`lane B: Billing`, `lane Billing`, `participant
     Billing`, `participant B as Billing`, `participant "Long name" as L`, `actor
     Customer`, `subgraph Warehouse`, PlantUML's `|Billing|`): "a lane is defined as
     'B = Billing', and its steps are written 'B: Step'", with the alias and the name
     the line gives (else the first ASCII letter of the name, or `L`); Mermaid's `end`:
     it closes a subgraph, a lane needs none;
   - the first line of another notation (`flowchart`/`graph` with or without a
     direction, `sequenceDiagram`, `stateDiagram`, `stateDiagram-v2`, `@startuml`,
     `@enduml`): which notation it is, and that a suiren diagram begins with
     `swimlane` or with its lanes;
   - `swimlane` with a word it does not know: the words it knows; for `LR`/`RL`
     `swimlane horizontal`, for `TD`/`TB` that lanes as columns are the default. With
     known words only (the line is not the first): they stand on the first line;
   - a code fence (three or more backticks or tildes, with or without an info string):
     a fence belongs to Markdown; a `.swim` file holds the diagram alone;
   - the comment markers `%%`, `//`, and `'`: a comment begins with `#`;
   - an arrow of another notation with no step of this DSL before it (`->`, `=>`,
     `<-`, `→`, `⇒`, `←`, or `--`, `==`, `..`, `...` between spaces; `C -> S: Order`,
     `C->>S: Order`, `Order -> Paid`): an arrow is `-->` between two steps, each with
     its lane.
   All of this lives on the path that already fails, so no source that parses
   changes, and no source that fails changes its type, line, or column.

The guide's table of mistakes follows: `<--` and `--` are warnings `looks-like-arrow`,
`[Start]` and `{Paid?}` warnings `looks-like-shape`, the branch without a label a
note `unlabeled-branch`; `Pre--check` stays silent. The list of kinds gains the new
one.

**Measured** (before the rules were settled): on the 40 samples in `examples/**/*.swim`
and the 23 `swimlane` blocks of `docs/COOKBOOK.md`, `README.md`, `CONTRIBUTING.md`,
`examples/markdown/README.md`, and `docs/llms.txt`, the new rules find nothing: no
warning of A or B, and no arrow without a label out of a decision (every sample labels
its branches, so nothing needed a label and the rule needed no exclusion). On 1,200
random diagrams (`richDiagram`, seeds 1 to 300, plain, hostile, with phases and
records, with notes and marks), A and B find nothing either, and no finding of before
is gone; C notes 1,742 arrows, as it should (the generator labels 30% of its arrows).

**What the tests hold**:
- `test/check.test.js`: every new finding on its wrong form, with its line and column
  and its message; every guard saying nothing; each fix as text (braces, square
  brackets, a start, each kind of Mermaid node, the nearest arrow for each line, the
  back arrow turned round with a comment, an indent, and CRLF) and each case without
  a fix (not last on its line, written twice, in a list, two arrows, nothing before the
  arrow, inside a shape; a name that would hold a shape again; two shapes); the loose
  end of such a step offers no fix of its own. The property that every fix parses,
  resolves its finding, and adds no warning runs over 40 random diagrams with seven
  wrong lines each, and asserts that every new fix appears among them. The samples are
  held to the check: nothing but loose ends.
- `test/parser.test.js`: every hint for its line (32 lines), the beginning of the
  message, the type, the line, the column, and `details` as before; lines that no hint
  fits keep the bare message, and the hint of a lane alias that is not ASCII stays.
- `test/llms.test.js`: the rows and kinds of the guide, as before.

**Alternatives considered**:
- Warnings for arrows without labels → they fail `suiren check` and CI for a common,
  harmless habit (the main path left bare); a note is seen and does not fail.
- Flagging `id(label)` (Mermaid's rounded box) → too many real names have that form
  (`f(x)`, `検品(全数)`, `Review (optional)`); the doubled and mixed openings are
  unambiguous enough.
- Flagging every name in square brackets or braces anywhere → names like `[Draft]
  report` or `Version {2}` are names; only a whole name or Mermaid's id form is.
- A fix for every back arrow → which step the rest of the line belongs to is not
  always clear (`S: Ship <-- W: Pick ..> C: Done`); a wrong fix applied without asking
  is worse than none.
- Suppression comments for a finding → no finding of the samples needs one, and the
  notes do not fail the check; to be decided when a real diagram needs it.
- Errors instead of warnings for `<--` or `{x}` → a name may hold them, and a diagram
  that drew yesterday must draw today (DD-065).

**Rationale**: A mistake from another notation should be answered where it is made,
in words that say what suiren wants, not by a loose end two steps away or by
"Invalid syntax". The warnings keep the guard that made `->` safe (a defined lane
right after), the shapes are flagged only where the whole name is shaped, and the
measured count of false alarms on every real diagram is zero.

**Verification**: 89 changes made on purpose to the built code and the guide, each
seen failing the tests it aims at and then undone: 12 to the arrows of the check (each
alternative of the pattern, its two guards, the nearest arrow, the messages, the
search past an arrow before a word that is no lane), 22 to the shapes (each branch,
each Mermaid opening, the guards, the fix and its condition, the loose end's fix), 12
to the fix of an arrow that points back (each condition, the line end, the indent,
the count of new arrows, a source that does not parse), 8 to the note (each condition,
the position, the arrow without a head and the labeled one between the same steps), 29
to the hints of the parser (each branch and pattern, the alias made from a name, the
parentheses), and 6 to the guide (its rows and its list of kinds). Changes that no
test could tell from the code were taken as the sign of code without a purpose and
removed: a lookahead after the arrow that points back, two conditions and an early
return of that fix, a length guard in the Mermaid shapes, a guard of the note on the
line of the next step, and a `try` and a count around a parse that cannot fail.
