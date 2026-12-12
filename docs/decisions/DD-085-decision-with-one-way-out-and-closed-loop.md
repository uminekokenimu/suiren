# DD-085: A Decision With One Way Out, and a Loop With No Way Out

**Status**: Current. The two checks of option A1 of DD-054 that were still
open (2026-11-24).

**Problem**: Two shapes of a flow that are usually a mistake drew without a word
(frame: `A = 受付`, `B = 倉庫`):

| Written | What it means | Said before |
|---------|---------------|-------------|
| `A: (開始) --> A: <在庫?> --> B: ((出荷))` | a question with one answer: the other branch is missing, or the step is no question | note `unlabeled-branch` for the arrow, at most |
| `A: (開始) --> A: 計画 --> A: 実行 --> B: 確認 --> A: 計画` | a circle that the work never leaves | nothing: every step has an arrow in and out |

DD-054 listed both among the mistake hints (A1); DD-083 and DD-084 did the others.

**Decision**: Two notes of the check (`check.ts`); the parser and the drawing do not
change.

1. **A decision with one way out: note, new kind `single-branch`**: a step of type
   decision with exactly one arrow out, not counting lines without a head (`---`, a
   record beside it). An arrow to itself counts as an answer (`--no-->` back to the
   question: wait and ask again). At the decision's first mention; `nodes`: the
   decision. The message: `Decision '在庫?' in lane A has one arrow out: a decision has
   an arrow for each answer (--yes--> and --no-->); a step with one way on is written
   as a plain step, without < >`. No fix: the missing answer is the author's, and so is
   the choice between adding it and making the step a plain one. Such a decision gets
   this note only: its one arrow without a label is no `unlabeled-branch` as well, since
   the label is not what is missing. A decision with no way out (nothing, or only an
   arrow to itself) stays with `no-way-out`. A decision whose only lines out have no
   head, silent here, gets `no-way-out` since DD-092.
2. **A loop with no way out: note, new kind `closed-loop`**: a group of two steps or
   more that lead to each other in a circle (a strongly connected component of the
   arrows) from which no arrow leads to a step outside the group. An arrow runs from
   its first step to its second whatever its heads, so one two-way arrow is no loop;
   lines without a head do not count. One finding per loop, at the step of the loop
   that is written first; `nodes`: its steps in the order written. The message names
   the steps (the first three, "and N more") and says what to add: `The steps '計画' in
   lane A, '実行' in lane A, and '確認' in lane B lead to each other in a loop that no
   arrow leaves; add a decision that leaves the loop, or an end`. No fix: where the way
   out goes is the author's. The steps of such a loop have no loose end, so this is the
   only finding they get. The groups are found as by Tarjan's algorithm, without
   recursion (`closedLoops()`), so a long chain cannot overflow the stack; the order of
   the arrows in the source does not change the finding.

Both are **notes**, not warnings: `suiren check` fails for neither without `--strict`.
A circle is often meant (plan, do, check, act; a machine that runs until it is
switched off), and a decision with one way out is sometimes a step drawn as a diamond
on purpose; a warning would fail the check for a drawing that is right.

The guide (`docs/llms.txt`) follows: its list of kinds gains both, "check by eye" gains
"Every loop has a way out: a decision that leaves it, or an end", the two "right" forms
of its table of mistakes that had a decision with one answer give it both (`S: <Paid?>
--no--> C: ((Wait))`), and the row of the branch without a label gives the decision a
second, labeled arrow, so that it still shows `unlabeled-branch`. Its test now holds the
right forms to having neither of the new notes. The guide is 15,149 characters, so its
budget is 16,000 by its rule (the size rounded up to the next 1,000).

**Measured** (before the rules were settled): on the 40 samples in `examples/**/*.swim`
both rules find nothing. Of the 26 `swimlane` blocks of `docs/COOKBOOK.md`,
`README.md`, `CONTRIBUTING.md`, `examples/markdown/README.md`, `docs/llms.txt`,
`docs/GUIDE.md`, and `docs/DSL.md`, one was flagged: the example of Markdown in
`docs/GUIDE.md` asked `<In stock?>` and had only the arrow `--yes-->`, a plain
omission, so the block gained `S: <In stock?> --no--> C: ((Backordered))` (it is a
quoted example and draws no file). On 1,200 random diagrams (`richDiagram`, seeds 1 to
300, plain, hostile, with phases and records, with notes and marks) `single-branch`
notes 881 of 1,978 decisions and `closed-loop` 235 loops (of 2 to 27 steps in the plain
seeds); the generator draws arrows at random, so these are true findings and say only
that the rules run on every kind of source. No finding of before is gone except the
`unlabeled-branch` of a decision with one way out, as decided.

**What the tests hold**:
- `test/check.test.js`: each finding with its line, column, nodes, and message (a
  decision with one arrow, labeled or not, beside a line without a head; loops of two,
  three, and five steps; a two-way arrow that is part of a loop); guards saying nothing:
  a decision with two ways out, also with a third line without a head, a decision whose
  only line out is one without a head, a decision with no way out or only an arrow to
  itself (`no-way-out` alone), a loop that a decision leaves, a loop one step of which
  leads to an end, one two-way arrow, lines without a head that close a circle; the same
  loop with its arrows in another order gives the same finding, a loop entered at a step
  that is not written first, two loops give two, also where the second written is
  reached first, and a loop that leads into a closed one gives one; on 60 random
  diagrams the loops found are exactly those of the definition. The samples still hold
  nothing but loose ends.
- `test/cli.test.js`: the help text names both; `suiren check --json` reports them, the
  exit code is 0, and 1 with `--strict`.
- `test/llms.test.js`: the list of kinds, the rows, and the right forms without the
  new notes.

**Alternatives considered**:
- Warnings → a circle is often meant and a diamond with one way on is sometimes drawn
  on purpose; a warning would fail `suiren check` and CI for a drawing that is right.
- Counting a line without a head as a way out → a record beside a decision or a loop
  is no answer and no exit; `no-way-out` keeps its own rule, which counts every line.
- Reading a two-way arrow as two arrows → then every `<-->` (a sync between two steps)
  would be a loop, and one that nothing leaves wherever the two steps end there.
- A note on every step of a closed loop → one loop, one finding, at the step written
  first, is what a reader can act on.
- A fix (an end after the last step, `<` `>` taken off) → which step leaves the loop
  and whether the question or its missing answer is wrong is the author's; a wrong fix
  applied without asking is worse than none (DD-083).

**Rationale**: Both are about the shape of the flow, not about a name or a line, so
nothing earlier in the check sees them. A note is seen in the editor and by
`suiren check --strict`, and fails nothing that is meant. The measured count of false
alarms on the samples is zero, and the one diagram of the documents that was flagged
was a real omission.

**Verification**: 37 changes made on purpose to the built code, the help text, and the
guide, each run against the tests it aims at: 36 seen failing and then undone, 12 to
the decision (each condition, the arrows without lines, the number of ways out it
needs, the `unlabeled-branch` it replaces, the message, the severity, the position, the
nodes, the kind), 18 to the loop (the size, the exit, both sorts, three steps of the
search, a two-way arrow read both ways, lines counted, each part of the names, the
message, the severity, the position, the order of the nodes, the kind), 1 to the help
text, and 5 to the guide (each new kind, the two right forms, the row of the branch
without a label). The line of "check by eye" is the one no test could tell, since no
test reads that list; it stays, as a sentence for the reader. In the search, the set of
steps still on the stack that Tarjan's algorithm keeps could not be told from its
absence either: without it an arrow into a group found already joins groups that have
an arrow out anyway, and never takes a step into a loop that nothing leaves. It was
removed, and a test holds the loops found in 60 random diagrams to the definition
(every step reached leads back), computed there by brute force.

A decision whose arrows carry one answer to different steps, or one answer written two
ways, is the note `repeated-answer` (DD-109).
