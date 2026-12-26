# DD-109: One Answer on Two Arrows of a Decision

**Status**: Current for the check; the scenarios it names left with DD-135. Found by a review.

**Problem**: a decision with two arrows of one answer to different steps
(`A: <Ok?> --yes--> A: Do it` and `A: <Ok?> --yes--> H: Notify`) drew without a word. The
scenarios then had identical titles ("Scenario 1: Ok?: yes" and "Scenario 4: Ok?: yes"),
and a policy's `answer: "yes"` covered both arrows silently. Answers written two ways
(`yes` and `Yes`) are the same mistake in another form: two answers that are one.

**Decision**:

- A new note, `repeated-answer`. No kind that exists fits: `unlabeled-branch` is an
  arrow without an answer, `single-branch` a decision with one way, `similar-names`
  names of steps. A note, like the other notes about a decision's arrows: a decision
  that starts two parallel paths on one answer is legal and may be meant.
- What it finds: the arrows out of a decision with a head and a label whose labels are
  the same name as the check compares names (Unicode compatibility form, runs of
  spaces, case: `sameNameKey`), when they are two ways or more. Arrows with the same
  label to the same step are one way, as the scenarios read them (`waysOut`, which
  joins arrows that differ only in their line), and get nothing. One finding per
  decision and answer, at the second arrow, with the decision and the steps reached as
  `nodes`.
- Its message names the answers and where they lead, and says what to do: give each
  arrow its own answer (different steps), or write the answer one way (one step). In
  both languages, through the tables of DD-106.
- A fix only where it is certain: answers written two ways that all lead to one step
  get one fix per spelling, which writes it on every such arrow (`Write the answer
  'yes' on every arrow`), offered only when the edited source parses and has no
  `repeated-answer` left for that answer. One answer to different steps gets no fix:
  which arrow means what is the writer's to say. Each finding brings the fixes of its own
  answers, also where the second arrows of two such answers stand on one line.
- The scenarios tell such ways apart: an answer that another way of its decision also
  has is followed in a title by the step it leads to, `Ok?: yes (to Notify)`,
  `Ok?：yes（Notifyへ）`. Other titles do not change.

The VS Code extension lists no kinds (its quick fixes take whatever `checkFixes` gives),
so it needs no change. The guide for language models lists the kind; its "check by eye"
line on labels now says that each arrow of a decision has its own answer.

**Limits**: answers that mean the same in other words (`yes` and `OK`) are not found.
