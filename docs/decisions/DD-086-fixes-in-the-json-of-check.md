# DD-086: The Fixes in the JSON of `suiren check`

**Status**: Current. Extends DD-069 (`suiren check --json`) and DD-070 (the fixes of
the check).

**Problem**: `suiren check --json` printed the findings, and `checkFixes(source,
finding)` knew how to resolve many of them as edits of the source (DD-070), but only
the VS Code extension offered them. A program or a language model in a loop of
writing, checking, and fixing read `'->' is no arrow; write -->` and had to work out
where `->` was and write the edit itself, or load the library and call `checkFixes`
for each finding with the diagram's source, which for a block of a Markdown file is
not the file.

**Decision** (`cli.ts`, `check.ts`):

1. **Every finding in the JSON has `fixes`**: an array, `[]` where there is none, of
   `{ "title", "preferred", "edits" }` in the order of `checkFixes` (the likeliest
   first). `preferred` is always there, `true` or `false` (the API leaves it out when
   it is false; a reader of JSON should not have to know that). An edit is
   `{ "line", "column", "endLine", "endColumn", "text" }` as `SourceEdit` has it,
   1-indexed like the finding's `line` and `column`, the end not included. Errors
   (`parse-error`, `unreadable`) have no `fixes`, as they have no `nodes`.
2. **Positions are those of the file.** For a Markdown file the lines count from the
   file's start, as the findings' lines do, and the columns get back what the lines of
   an indented block lost (up to the fence's indentation, DD-032), as the extension's
   quick fixes do. The findings' own columns, and those of a parse error, are mapped
   the same way, in the text output and in the JSON: before, they were the columns
   inside an indented block, so a finding and its fix would have pointed to different
   places (a fix of the output, found while writing this record). The warnings that `suiren markdown` prints and the errors of `syncMarkdownImages` and `renderMarkdown` had the same fault and have the file's columns since DD-087; the plugins, which see only a block's source, give the column in it. Replacing each range of one fix by its `text` in the file's text,
   all at once (from the last to the first, or with `applyEdits`), gives a file whose
   diagram parses and no longer has the finding.
3. **Nothing else changes** (but for the columns of indented blocks above): the text output of `suiren check`, its exit codes, and
   the public API (`checkFixes` keeps its signature and results). The help's line for
   `--json` says "the findings and their fixes".
4. **Cost**: the shared work is done once per diagram. `fixesOf(source)` in
   `check.ts` (internal, not exported by the package) parses and locates the source
   once and indexes the mentions of each step, and returns a function that gives the
   fixes of one finding exactly as `checkFixes` would; `checkFixes(source, finding)` is
   now `fixesOf(source)(finding)`. The command asks for it only when a diagram has a
   finding, so a clean diagram costs nothing more. Each fix is still parsed after its
   edits, as `checkFixes` promises a fix that parses (see the alternatives).
   Since 2026-12-26 (after release 0.2.2) `fixesOf` is gone: each rule of the check hands
   what it found to the maker of its fix (`findingsWithFixes` in `check.ts`, internal), and
   the command takes the findings with their fixes from one reading. `checkFixes` takes a
   plain finding, also one read back from JSON: it runs the rules again and picks the same
   finding by kind, place, and steps. The findings and fixes are the same as before.

The guide (`docs/llms.txt`) follows: the finding it shows carries its fix as the
command prints it (the test compares the two and applies the fix), a bullet names the
fields of `fixes`, and the loop says how to apply one: all edits of one fix together,
from the last to the first; a `preferred` fix unless something else was meant; then
check again, since the other findings' positions have moved. The guide grew from
15,149 to 15,849 characters, within its budget of 16,000; nothing had to be shortened.

**Measured** (`suiren check --json`, wall time of the process,
five runs each): a source of 902 lines (30 kB; `n = 300` of a generator: decisions with
two arrows without labels, and loose steps) with 1,200 findings: 600 `unlabeled-branch`,
300 `no-way-in`, 300 `no-way-out`, and 600 fixes among them.

| | Before | `checkFixes` per finding | After (`fixesOf`) |
|-|--------|--------------------------|-------------------|
| `check --json`, the large source | 0.13 to 0.16 s | about 12 s (in-process) | 2.3 to 2.6 s |
| `check` (text), the large source | 0.15 to 0.18 s | | the same |
| `check --json`, the 1000-part sample (few findings) | 0.11 s | | 0.13 s |

Calling the public `checkFixes` for each finding took 10.5 to 12.2 s, nearly all of it
a parse (4.4 ms) and a `locate` (4.1 ms) of the whole source per finding. With
`fixesOf` the fixes take 2.0 s, which is the one parse of the edited source per fix
(600 × 4.4 ms) that a fix that parses requires; findings without a fix cost nothing.
A diagram of the usual size with a few findings takes as long as before.

**What the tests hold**:
- `test/cli.test.js`: the JSON's fixes are those of `checkFixes`, placed in the file,
  for a `.swim` file, standard input, and a Markdown file with two blocks, the second
  indented under a list item with one line less indented than its fence (lines and
  columns of the document, three edits written out); fixes in their order, a preferred
  one and one that is not, `[]` for a finding without a fix; applying each fix of the
  JSON to the file's text gives a file that parses, has the finding no more, and warns
  about no more than before, on 23 wrong forms of DD-083 to DD-085 (every kind that has
  a fix: names written two ways, empty lanes and phases, the forms of other notations,
  loose ends), on three samples made wrong (`->`, a lane without steps, a loose step, a
  name written a second way), and in the Markdown file; the notes of DD-085 have `[]`;
  on 20 random diagrams (hostile names, phases, groups) the fixes printed are those of
  `checkFixes`; errors have no `fixes`; the text output is as it was; the help says it;
  in an indented block a finding's column and its fix's first edit point to the same
  place of the file, in the JSON and in the text, and so does a parse error's column,
  while a block that is not indented keeps its columns.
- `test/llms.test.js`: the shown finding equals the printed one, with its fix; the
  fix applied resolves it; the bullet names every field and says that the end is not
  included and that `[]` is common; the loop says how a fix is applied; errors have
  neither `nodes` nor `fixes`.

**Alternatives considered**:
- A flag that applies the fixes (`suiren check --fix`, preferred ones only) → not this
  task; it writes files, and which of several fixes to take is a choice that the JSON
  now leaves to its reader. A later decision may add it on top of these fields.
- `preferred` only where it is true, as in the API → every reader of JSON would test
  for its absence; a field that is always there is simpler to read and to document.
- Positions of the diagram, with the block's first line beside them → every reader
  of a Markdown file would map them again, and the findings' lines are already the
  file's.
- Checking all fixes of a diagram with one parse (apply the fixes that do not overlap
  together, and test them one by one only where that fails) → the large source would
  take about 0.2 s, but a set that parses does not prove that each fix parses alone,
  and that is what DD-070 and this record promise. One parse per fix is the price of
  the promise; a source with hundreds of fixable findings is rare, and 2.4 s is paid
  once by a program.
- Fixes in the public API for many findings (`checkFixes(source, findings[])`) → the
  API stays as it is; `fixesOf` can be exported later if there is a need.

**Rationale**: The fixes existed and were tested (DD-070); printing them where the
findings are printed lets a program or a language model resolve a finding without
guessing the edit or knowing the library, and the positions of the file are the ones
it can use. Parsing once per diagram instead of once per finding turns a cost that
grew with the square of the source into one that grows with the number of fixes.

**Verification**: for the columns of indented blocks, 4 more changes (a finding's
column left inside the block in the JSON and in the text, a parse error's column, all
of them), each seen failing; the guard that keeps a missing column missing is the one
no test can tell, since every finding and error with a line has a column now. 29 changes made on purpose to the built code, the help text, and
the guide, each run against the tests it aims at; all 29 seen failing and then
undone: 18 to the command line (the field left out, `preferred` left out when false,
always true, or not a boolean, the title or the text left out, the order of an edit's
keys, lines or columns not moved into the document, the shift not bounded by a line's
own spaces, the fence's indentation ignored, the end placed on the start's line, only
the first fix, the fixes reversed, the fixes of one block used for the next, errors
and unreadable files with `fixes`, the help), 2 to `fixesOf` (only the first mention of
a step indexed, one list of fixes shared between findings), and 9 to the guide (the
fix left out of the example, not preferred, another column, errors with fixes, each
part of the bullet and of the loop). Two pieces of code that no test could tell from
their absence were removed: a fallback for a step without a mention (every step has
one; checked on 36,835 steps of random diagrams of every kind) and a count of the
warnings kept between findings, a saving no test sees. A guard that skipped the fixes
of a diagram without findings became a function asked for on the first finding.
