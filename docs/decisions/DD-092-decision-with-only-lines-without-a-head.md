# DD-092: A Decision Whose Only Lines Out Have No Head

**Status**: Current; the scenarios it names left with DD-135, and their reading of such a line
stays that of the check. Closes a gap of DD-085 that was found with it. No new kind of finding is
made, the scenarios' reading of a line without a head is followed, and other steps
joined to a record by a line stay silent.

**Problem**: A decision with an arrow in and only a line without a head out drew
without a word (frame: `A = 受付`, `B = 倉庫`):

| Written | Said before |
|---------|-------------|
| `A: (開始) --> A: <在庫?> --- B: [(台帳)]` | nothing |

`no-way-out` counts every line out, with or without a head, so the decision had a way
out; `single-branch` (DD-085) counts arrows only, and needs one. A decision asks a
question, and its answers are arrows: the scenarios (`waysOut` in `scenarios.ts`) read
a line without a head as no way at all, so this decision is where every scenario
through it stops. DD-085 kept `no-way-out`'s rule on purpose ("a record beside a
decision is no answer and no exit"), and its test held the line above to no finding;
the case itself was left over.

**Decision**: The note `no-way-out`, for a step of type decision that has lines out
but no arrow out (an arrow being any line with a head: `-->`, `..>`, `==>`, and the
two-way forms written from the decision; an arrow to itself counts, as in DD-085). At
the decision's first mention; `nodes`: the decision. The message says why, since the
decision does have a line: `Decision '在庫?' in lane A has no arrow out: a line without
a head (---) is no answer; a decision has an arrow for each answer (--yes--> and
--no-->)`. No fix: the answers are the author's, as for `single-branch`.

- **Why `no-way-out`, not `single-branch`**: the decision has no answer, not one; in
  the scenarios it leads nowhere, which is what `no-way-out` says. `single-branch`
  stays "exactly one arrow out", so a decision with one arrow beside a line without a
  head keeps that note alone.
- **Two-way arrows** are read as the scenarios read them, from their first step to
  their second: `A: <在庫?> <--> B: x` is one arrow out of the decision (with a line
  beside it: `single-branch`), while `B: x <--> A: <在庫?>` is an arrow into it, so a
  decision with that and a line out gets this note.
- **Other steps** keep the rule of before, which counts every line: a plain step whose
  only line out goes to a record, and a record, are silent as they were. Only a
  decision asks for an answer.
- A decision with nothing out at all keeps the message of before ("leads nowhere; mark
  an end as ((Name))"), and a decision with only an arrow to itself and a line gets
  `single-branch`, as in DD-085.

The guide (`docs/llms.txt`) says in its rules that a line without a head is no answer
(46 characters; it is 15,893 of its budget of 16,000). Its list of kinds is unchanged.

**Measured**: on the 65 diagrams of the repository (the samples in `examples/**/*.swim`
and the `swimlane` blocks of every Markdown file and of the guide) the new case is
found nowhere; `npm run examples` changes no file.

**What the tests hold** (`test/check.test.js`): the finding with its kind, severity,
line, column, nodes, and message; two lines without a head, and a two-way arrow written
from the other step beside a line, give it too; no fix. Guards: a decision with one
arrow (labeled, two-way from the decision, or to itself) beside a line keeps
`single-branch` alone; a decision with two answers and a line, a plain step whose only
line out goes to a record, and a record whose line goes to an end say nothing. The
guard of DD-085 that held a decision with only a line to no finding now holds it to no
`single-branch`.

**Alternatives considered**:
- `single-branch` with "no arrow out" → the kind's name and its rule say one arrow;
  stretching it to none would make it two rules under one name.
- Counting lines without a head as no way out for every step → a step that writes a
  record and then ends there would get a note for a drawing that is right, and the
  samples write records that way.
- A new kind → out of scope, and the guide is at its size ceiling.
- A fix (the line turned into an arrow) → which answer the line was meant to be, and
  whether a second one is missing, is the author's.

**Verification**: the condition taken out of the built code (`false` in its place) and
the message changed in the built code: the new test failed each time, and passed once
the code was restored.
