# DD-082: A Guide for Language Models

**Status**: Current. Option A2 of DD-054 (decided 2026-11-21).

**Problem**: A language model asked for a swimlane diagram writes what it knows from
Mermaid, PlantUML, or a Japanese input method (`->`, `-->|yes|`, `{Ok?}`, `lane C:
Customer`, a code fence), or reads `docs/DSL.md`, which is long, written for people,
and full of history. Two models that read only `docs/DSL.md` wrote parseable diagrams
but left out starts and ends, let information flows begin nowhere, and invented two
steps to hold a line between two lanes; they could not tell whether an end may have a
line out, which phase a step in the middle of a chain belongs to, or whether a label
may hold spaces. Nothing told a model the loop of writing, checking, and fixing.

**Decision**:
1. **One page, `docs/llms.txt`**, Markdown, in English with Japanese in the examples.
   It begins as the llms.txt convention does (`# suiren`, then a blockquote) and is
   self-contained: no decision numbers, module names, history, or relative links; at
   the end three full URLs name the syntax, the cookbook, and the guide.
2. **What stands in it, in this order**: one small complete diagram; the grammar on
   one page (a table of every kind of line, the ten shapes, the kinds of arrows); the
   rules, one line each, what the parser demands and what makes a diagram good
   (including the answers to the two readers' questions: an end may have a line out
   to a record, a step belongs to the phase where it is first written also in the
   middle of a chain, a relation between lanes is drawn between two existing steps);
   the common mistakes as a table of wrong and right lines with what suiren does with
   the wrong one; three more examples (Japanese with phases, numbers, notes, and
   emphasis; horizontal lanes with a list and parallel checks; a screen diagram with a
   group, records, messages, a link, and a legend); the loop of `suiren check --json`,
   with one finding as the command prints it, the severities and kinds, the exit
   codes, rendering, and the two functions for code; what to verify by eye without
   tools; the block in Markdown. What a writer of diagrams does not need stays out:
   options, themes, the editor, how the layout works.
3. **Mistakes as they are today.** Each of the 27 rows was run: 14 wrong forms are errors,
   9 are reported by the check (7 warnings, 2 notes), 3 are silent (another meaning
   and no finding), and one, full-width syntax typed with the input method, is read
   as typed. The table names the outcome with a word the test reads (`Error`,
   `Warning` or `Note` and the kind, `Silent`, `Same`) and gives the frame of three
   lanes that every row stands in.
4. **The guide is shipped in the package** (`files` in `package.json`), so that
   `node_modules/suiren/docs/llms.txt` is at hand wherever suiren is installed, for a
   model working in that project. npm adds the README of every folder it packs, so
   `docs/.npmignore` keeps the index of the documents out of the package. The README,
   the index of the documents, and the guide's section on checking point to the guide.
5. **A size budget**: the page is about 14,400 characters, a little more than half of
   `docs/DSL.md`; the test holds it under 15,000 and fails when it shrinks by 1,000,
   so the budget moves with it and never goes above 16,000. The table of mistakes is
   the largest part (about 4,300 characters). It stays: DD-054 asked for it, a test
   proves every row, and it is where a writer who comes from another notation finds
   the habit named. The trial below cannot tell whether a model needs it: no draft
   held a form of another notation, with the guide or with `docs/DSL.md`.

**What the tests hold** (`test/llms.test.js`; the guide is the source, the tests hold
no copy of it):
- Every `swimlane` block is a complete diagram: it parses, `checkDiagram` finds
  nothing (no warning and no note), the layout is clean by `test/invariants.js`, and
  it renders.
- The blocks use every feature that a sample in `examples/**/*.swim` uses, compared
  through the parse results (shapes, kinds of arrows with and without labels, links,
  notes, marks, phases, groups, legend entries, title, numbers, mode, orientation);
  a key of `ParseResult`, a node, or an edge that the comparison does not know fails
  the test, so new syntax cannot slip past it. The forms that leave no trace in a
  parse result (a list, a step without its lane, a chain, both kinds of comment, a
  standalone step) are checked on the source.
- Every row of the mistakes table, placed in its frame: the right form parses with
  no warning on its lines; the wrong form is an error, or has the named warning or
  note on its lines, or has no finding there and another meaning than the right form
  (`Silent`), or the same meaning (`Same`).
- The loop: every `suiren …` command uses only subcommands and flags of the help
  text; the finding shown is exactly one that the built command prints for the
  guide's wrong line, every printed entry has its keys, a clean example prints `[]`,
  an error has no `nodes`; the severities and kinds listed are exactly those of the
  code (`CheckKind` and the command line's own); the exit codes are 0, 1, and 2 as
  written, with and without `--strict`.
- The form: the llms.txt start, the budget, no `DD-` number, links only by full URL
  to files that exist, the three pointers, and the package: a dry run of `npm pack`
  lists the guide and no other document.

**Tried with models** (a small trial): eight processes described in prose, four in English and
four in Japanese, which between them ask for every kind of line (stages, a heading,
remarks at steps, a common name above lanes, parallel work, records, a link, numbers,
the screen mode, emphasis, lanes as rows, kinds of lines with a legend, a list of
parts). Two language models, a small one and a medium one, each wrote all eight after
reading one document and nothing else, with no command to run. Every draft was parsed,
checked, and compared with what its scenario asks for.

| Read | Characters | Parse | Nothing found by the check | Everything asked for |
|------|------------|-------|----------------------------|----------------------|
| `docs/DSL.md` | 26,800 | 16 of 16 | 12 of 16 | 16 of 16 |
| `docs/llms.txt` | 14,200 (the first draft) | 16 of 16 | 16 of 16 | 16 of 16 |

- After `docs/DSL.md` four drafts had loose ends: an end or a start not written as
  one, a flow of information that begins nowhere, two steps invented to hold a two-way
  line. The rules of the guide about starts, ends, and lines between steps that exist
  come from them, and so do the answers to what the readers could not tell (an end
  with a line out, the lane of a bar, the phase of a step in a chain, labels with
  spaces).
- After the guide the loop had nothing to do: both models ran `suiren check --json
  --strict` once per file and got an empty list each time.
- The small model then rewrote a Mermaid flowchart (subgraphs, `-->|yes|`, `-.->`,
  `==>`, `---`), a PlantUML activity diagram in Japanese (swimlanes, `repeat`, `fork`,
  a note), and a Mermaid sequence diagram from the guide alone: 3 of 3 parse, with
  nothing found by the check.
- What the readers of the first draft could not tell went into the guide: which way
  horizontal lanes flow, that a `group` line follows its lanes, where a bar is
  drawn, that any step takes a link, what a start names.
- Sixteen drafts a row show no fault; they do not say how rare faults are. To try a
  later version: fresh models that read only the guide, prose that asks for every
  kind of line, and `suiren check --json --strict` on every draft.

**Alternatives considered**:
- Generating the guide from `docs/DSL.md` → that document explains to people and
  keeps reasons and history; a model needs a different selection and order (mistakes,
  the loop), which a generator would not choose. The tests keep the hand-written page
  true instead.
- A longer guide (all of `docs/DSL.md` and the cookbook) → costs a model's context on
  every use, and the rules that matter drown; the full documents are linked.
- The conventional `/llms.txt` at the repository's root, a list of links → the root
  holds only its known files, and links alone make a model read the long documents;
  a self-contained page works in a chat without tools too.
- A command that prints the guide (`suiren guide`) → convenient for agents, but not
  part of this decision; the file in the package serves the same purpose for now.

**Rationale**: A model writes good diagrams at the first attempt when it has the
grammar, the rules, the mistakes it is likely to make, and examples on one page, and
it fixes the rest when it knows the loop and the exact output of the check. The page
can only be trusted if it stays true, so every statement a test can reach is held to
the built code.

**Verification**: 42 changes made on purpose, each seen failing the tests it aims at
and then undone: 3 to the diagrams (a loose step, a branch that makes a look-alike,
the SVG root of the renderer in `dist/`), 4 to the features (no `numbered`, no
headless legend, no link, a label on the only unlabeled two-way arrow), 3 to the forms
(the standalone step, the step without its lane, the list written out), 8 to the
mistakes table (outcomes, kinds, a right form made wrong or of another meaning), 2 to
the commands (an unknown flag and subcommand), 4 to the JSON (a column, the missing
`nodes`, the empty list, errors with `nodes`), 3 to the kinds and severities, 4 to the
exit codes (two in the guide, two in `dist/cli.js`), 3 to the form (1,000 characters
more or fewer, a start without the blockquote), 3 to the links, and 5 to the pointers
and the package (the fifth: without `docs/.npmignore` the package held
`docs/README.md`, which the dry run of `npm pack` found).
