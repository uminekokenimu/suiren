# DD-088: The Scenarios of a Diagram

**Status**: Superseded by DD-135: the scenarios were removed in 0.3.0. Option A4 of DD-054 (2026-11-24); loops that cross amended
2026-12-25 (the section at the end). The
meaning in outline: one answer at every decision, parallel work along every other arrow,
a way back at most once, lines without a head no ways; with a covering set, a core
module on the parse result, bounded work, and a command with its outputs.

**Problem**: A diagram with decisions describes several courses of events: the claim is
approved at once, or sent back once and then approved. Each is a unit for an acceptance
test, a review checklist, or an evaluation case ("walk me through the case where the
manager sends the claim back"), and a few of them that take every answer of every
decision are a test plan. Nothing in suiren listed them; a reader had to trace the
drawing by hand, and a model reading the text had to do the same without a definition.

**Decision**: a core module `scenarios.ts` on the parse result (`listScenarios`,
`scenarioText`), and the command `suiren scenarios`.

1. **What a scenario is** (each rule can be checked by hand on the drawing):
   - **Starts**: a scenario begins at one start, a step `(Name)`. A diagram without one
     starts at each step that nothing leads to; one in which every step is led to (a
     circle), at the first step written. Several starts give the scenarios of the first,
     then those of the second, in the order written: each start is a trigger of its own.
     A step that nothing leads to in a diagram with a start (a loose step) is in no
     scenario.
   - **Decisions and parallel work**: at a decision a scenario takes one arrow out, an
     answer. Every other step with several arrows out, and a fork bar, sends the work on
     along all of them; the parts are told apart (`[a]`, `[b]`, `[a.b]` for parallel work
     inside part `a`), and where they meet again the part is what they share. A step
     with two arrows to one step (two labels) is no fork.
   - **Ways back**: an arrow that returns to a step on the way to it. Exactly: the arrows
     that a depth-first walk from the starts (then from every other step), following
     the arrows in the order written, finds leading to a step still on its way. For a
     loop with one way in, which is every loop of the samples, these are the arrows into
     a step that every way from a start to the arrow passes, whatever the order of the
     lines; a test holds the claim's loop to that. The **loop** of a way back from X to
     Y is the steps on a way from Y to X that uses no way back.
   - **At most once**: a **pass** of a step is the set of ways back already taken whose
     loops hold the step (the section at the end says how far exactly). A way back is
     taken at most once in each pass, so a loop is gone around once, and a loop inside
     another once in each pass of the outer one (its way back is taken again after the
     outer way back, which starts a new pass of the inner loop's steps). Loops that
     cross (two ways back into one step, from two branches) are passed as one: each of
     their ways back is taken at most once, in any order, until the work leaves them all
     (the section at the end). A step outside a loop is in no pass of it, so the work
     after a loop is not repeated. In the second pass a decision does not take an answer
     that could lead to an end of the diagram but now leads only around the loop again
     (the scenario would stop in the middle of the loop: in the claim, `no` the second
     time would stop at *Revise*); where every answer is such a one, they are all taken,
     so a loop that nothing leaves still gives its scenarios.
   - **Once in each pass**: a step is reached once in each pass, however many parts of
     parallel work lead to it, so a join after a fork comes once, and a decision reached
     by two parts answers once.
   - **The end**: a scenario ends when no part has a way on: every part is at an end, at
     a step without arrows out, or at a step whose only ways on are ways back already
     taken in its pass. A step and its pass are finite, and each is in a scenario once,
     so every scenario is finite.
   - **Lines and heads**: lines without a head (`---`) are no ways; a two-way arrow runs
     from its first step to its second, as in DD-085.
2. **The order and the parts**: scenarios come start by start, and for each in the
   order of a depth-first search over the answers, the answer written first first. The
   steps of a scenario are in the order of the flow: a step after every step that leads
   to it in the scenario, the parts after a fork one after the other (the first arrow's
   first), a join after its parts. Each answer gives the decision, the label (null
   without one), the step it leads to, and where the decision stands in the steps.
3. **A covering set**: scenarios in which every answer of every decision that some
   scenario takes occurs at least once (an answer: a decision and one of its arrows).
   Greedy and without the list: every visit (a step in a pass) that a scenario can reach
   is found first; then scenario after scenario, each takes at every decision an answer
   that no scenario so far took (of those, the one nearest to the next such answer),
   else the answer nearest to one, until all are taken. Each scenario takes a new answer:
   its start is nearer to one, and each step on goes nearer. A diagram without decisions
   gets one scenario, so that a test plan is never empty. The same input gives the same
   set.
4. **Limits** (DD-073): the scenarios of decisions in a row multiply (2^40 for 40
   decisions with two answers each). `maxScenarios` (default 1,000) stops the list, and
   `complete: false` says so; `maxWork` (default 1,000,000; the hardest inputs tried
   take about 0.1 s in all) bounds each of three parts on its own: reading the flow with
   its visits, the list, and the covering set, counted in arrows followed and steps
   copied (no clock). A part that runs out stops with what it has: the list with
   `complete: false`, the covering set with `coverComplete: false`, and a flow too large
   to read with an empty listing that says both (but see the end: loops that cross). The
   covering set has its own budget, so a long list leaves it its share. A limit that is
   not a whole number of 1 or more is a `RangeError`.
5. **The command**: `suiren scenarios file.swim` (also `-` and Markdown files, block by
   block, as `check` reads them) prints, for each diagram, its name (a block: the file
   and its first line), the count, then each scenario: its answers, and its steps each
   with its lane's name, its part in parallel work, how many times it is reached ("(2nd
   time)"), the answer of a decision ("→ no"; without a label "→ to Stop"), and step
   numbers where the diagram is numbered (or with `--numbered`); last, which scenarios
   make the covering set, or the set in full ("C1", ...) where the list does not hold
   it. `--cover` prints the covering set alone. `--locale ja` writes the generated words
   in Japanese (as the texts for screen readers have them); the names are the
   diagram's. `--json` prints an array, one entry per diagram, `file` (and `line` for a
   block), `scenarios`, `cover`, `complete`, `coverComplete` (with `--cover`: `cover`
   and `coverComplete` alone); steps are `{ id, branch }` with the step's ID
   (`ALIAS:Name`), answers `{ decision, label, to, step }`; an error is
   `{ file, line, column, error }`. Exit 1 when a file cannot be read or does not
   parse, 2 on wrong usage (`--cover` without `scenarios`, no files), 0 otherwise, also
   when a limit cut the list. One new flag, `--cover`; `--json` now applies to `check`
   and `scenarios`.

```
claim.swim: 2 scenarios

Scenario 1: OK?: no, OK?: yes
  Customer: Submit
  Manager: OK? → no
  Customer: Revise
  Manager: OK? (2nd time) → yes
  Manager: Paid

Scenario 2: OK?: yes
  ...

Scenario 1 takes every answer.
```

**Measured** (the definition above, on the 41 samples in `examples/**/*.swim`): a median
of 6 (the 20th and 21st of 41), 165 at most (`business/returns-claims.swim`), then 157
(`service/maintenance.swim`), 49 (`business/ringi.swim`), 45 (`business/incident.swim`),
and 32 (`ai/agent-guardrails.swim`), as counted on 2026-12-25; 16 for the 1000-part
machine; covering sets of 1 to 7 scenarios (7 for `ringi.swim`, 5 at most among the 32
samples of DD-054's time). Every sample is listed in full within 21,165 units of work
(the machine), a fiftieth of the default. On the 32 samples of DD-054's time, as they
are today, the median is 7 and the largest 157 (counted before the amendment at the
end).

DD-054 counted, with a prototype, a median of 5, at most
21, and 16 for the machine. The machine agrees; the large differences are in three
samples whose loops hold decisions, and come from the rule that a second pass answers
its decisions afresh, which is what "one answer at every decision it reaches" says:

- `maintenance.swim` has a loop of visits (`次回点検あり?` → `訪問予約`) inside a loop of
  contract years (`契約更新?` → `保守契約書`). One year has 12 courses: the 3 answers of
  `異常あり?`, then either the end of the visits or a second visit with its own 3 answers
  (3 + 3 × 3). With the contract declined (1), one year (12), or a year, a renewal, and
  a second year (12 × 12), that is 1 + 12 + 144 = 157.
- `returns-claims.swim` sends every course that reaches `受領確認` on to `是正処置の記録`
  and back to `不具合DB登録`, an arrow from a plain step, so as parallel work the cause
  and the remedy are decided a second time and their answers multiply.
- `incident.swim` has a loop for a reopened ticket around the loops of an escalation
  and of a refused change.

The prototype evidently did not multiply the answers of a second pass. Counting the
courses through a loop again is what a test of the loop needs (the second visit can
find something else than the first), and the covering set stays small (2 for
`maintenance.swim`, 4 for `returns-claims.swim`), which is what a test plan uses.

**What the tests hold**:
- `test/scenarios.test.js`: the scenarios listed by hand, with their answers and steps,
  of a line, one decision, decisions in a row and nested, a fork and a join with a
  decision in one part, parallel work inside parallel work, a decision reached by two
  parts of parallel work, a loop taken once, a decision that asks again (an arrow to
  itself), a loop inside a loop (six scenarios), the same loop with its lines in another
  order, two starts, a loose step, a diagram without starts, a circle, lines without a
  head and a two-way arrow, answers without labels, an answer into a loop that nothing leaves (taken), a
  second pass whose every answer could end and no longer does (each taken), and a loop
  that nothing leaves; the
  covering sets of four of them. On 40 random diagrams (`richDiagram`, plain, hostile,
  with phases and records, with notes, marks, and numbers, with groups): every scenario
  begins at a start, each step after the first follows an arrow from a step before it,
  each decision answers at most once with an arrow of the diagram whose step is in the
  scenario, a decision without an answer and every other step leave out no arrow whose
  step is missing from the scenario; the same source gives the same listing; the
  covering set takes exactly the answers of the full list, with scenarios of the list;
  a smaller limit cuts the list where it was and leaves the covering set as it was.
  Limits: 40 decisions in a row (1,000 listed, `complete: false`, a covering set of 2
  that takes all 80 answers, also within 20,000 units of work), a list that ends at its
  limit, one cut before its last start, 20 loops one inside another, a list cut by work
  with its covering set complete, both cut, 300 ways back that cut the reading of the
  flow, the work of the rounds of a covering set (300 starts, a decision each), and
  limits that are not whole numbers. Every sample complete within 40,000 units of work,
  with at most 200 scenarios and a covering set of at most 8; the median and the
  largest above. The text: in English with parts, numbers, and a step reached again; in
  Japanese with the covering set alone and numbers on request; a list cut by its limit
  with the covering set in full; a listing cut before its first scenario; no steps; no
  decisions; answers without labels; the third and fourth time. The exported names.
- `test/cli.test.js`: the text and `--cover`; Japanese and `--numbered`; JSON with and
  without `--cover`; the blocks of a Markdown file (one indented under a list item)
  named by their first lines; standard input, in-process and as a program; parse errors
  with the file's places (an indented block), a missing file, and the files after them;
  a blank line between two diagrams; the usage errors (`--cover` with a render, `check`,
  or `markdown`; no files; a bad locale; `-` twice) and the help's line; watching.
- `test/boundaries.test.js`: `scenarios.ts` imports only the types, the numbers of the
  steps (`metrics.ts`), and the type of a locale.
- `test/docs.test.js`, `test/llms.test.js`: the subcommands and flags of the help are
  those of `docs/GUIDE.md`, and the guide for language models names only those.

**Alternatives considered**:
- **All paths with loops unrolled further** (each loop up to k times, or until a
  length): k = 1 is what a test of a loop needs (the loop is entered, gone around, and
  left), and every further round multiplies the list again without a new answer; a
  length cut would make the list depend on how long the names of the paths are.
- **A loop at most once in a whole scenario**, not once in each pass of the outer loop:
  smaller numbers (76 for `maintenance.swim`, counted by hand), but a second year of a contract could
  then never have a second visit, and it needs the whole history of a part, so the parts
  of parallel work that meet after one of them went around a loop would no longer meet.
- **Each start's flow together** (all starts at once as parallel work): two starts are
  usually two triggers of one process (a phone order, a web order), and the scenarios of
  both at once would multiply what is one or the other.
- **Scenarios as pictures** (the drawing with one scenario in bold): useful in review,
  but it needs the renderer and a picture per scenario; drawing a scenario is left
  out, and the IDs of the JSON are what such a drawing would take later.
- **A test generator** (test files in a framework, from the scenarios): every project
  has its own framework and its own way to drive a system; the scenarios as text and
  JSON are the part that is the diagram's, and a generator for one framework is a few
  lines on top of the JSON.
- **The ways back of the layout** (`ranks.ts`, DD-014): they are what the drawing shows
  as loops, but they are chosen to make rows short, in two runs whose winner depends on
  the lengths of paths, which a reader cannot check by hand; for a loop with one way in
  both give the same arrows.

**Rationale**: The definition follows what a reader does with a finger on the drawing:
one answer at each diamond, every branch of a plain step or a bar at once, a loop once
round, each step once per round. Each rule can be checked by hand, every scenario is
finite, and the limits keep any source, however hostile, short and small. The covering
set, found without the list, stays small where the list grows large.

**Verification**: 45 changes made on purpose to the built code and to
`docs/GUIDE.md`, each run against the tests it aims at; all 45 seen failing and then
undone. 35 to `scenarios.js`: lines without a head read as ways, a two-way arrow read
both ways, each fallback of the starts, a self arrow not a way back, the loop of a way
back as either reach instead of both, ways back taken again, no visit merged, the
answers of a second pass not left out, left out also where nothing ends, none left
where all would be, a single answer not taken, the parts not nested, the shared part of
a join, the steps in the order reached, the order of the answers, a list cut and called
complete, the answer's place, the covering set without its preference for new answers
(it then ran past the time limit: its scenarios took no new answer, and only the limit
on work ended each listing), without the nearest answer, without marking the answers of
its own scenario, with every distance 0, empty without decisions, without a budget of
its own, without the work of its rounds, the work of a search, a limit of 0 taken, and
eight to the text (a step reached again, the ordinals, the numbers of the covering set
unsorted, the covering set in full left out, numbers on request, no steps, nothing
listed, the place of an answer). 8 to `cli.js`: `--cover` taken with other commands,
the JSON with `--cover`, the line of a block, the blank line, watching, the locale, the
numbers, the subcommand itself. 2 to `docs/GUIDE.md`: the flag's row, the subcommand's
name. An earlier set of such changes left three unseen, each now with a test of its own: an
answer into a loop that nothing leaves was left out with the others, a decision whose
every answer was left out took none, and the work of each round of the covering set
was not counted. A fourth, the work of the steps that a search does not reach, went
with the search's arrays: the searches now cost what they reach.

## Loops that cross, amended 2026-12-25

**What was wrong**: the list held courses that stop in the middle of the flow at a
decision, with an answer and nothing after it, though an end could be reached. A way back
was forgotten as soon as the work stood on a step outside its loop. Two loops that cross
therefore reset each other: after the first way back and then the second, the first was
free again, and taking it led to a step in a pass where the scenario already was. The
scenario ran into its own course and ended there; courses that go around both loops and
then on to an end were missing. The same happened where the second loop is inside the
first but its way back passes a step of its own (*Rework* on the way from *Good?* back to
*Mend*): that step is on no way forward to the end of the outer loop, so the outer way
back was forgotten on it. Four samples listed such answers (68 of the 105 scenarios of
`incident.swim`, 6 of 30 of `agent-guardrails.swim`, 4 of 24 of
`ai-assisted-development.swim`, 2 of 6 of `batch-plant.swim`), a fifth
(`returns-claims.swim`) ran into itself along the arrow of a plain step, and so did 258 of
900 random diagrams, 76 of them at an answer.

**The rule now**:

- A **knot** is a set of steps that lead around to each other: from each of them the work
  can come back to it by way of any other. The loop of a way back is what it was (the
  steps on a way from its second step to its first without ways back).
- A loop is **inside** another when it begins at a later step of the other, or begins at
  the same step and the other holds all its steps and more. Loops of a knot of which
  neither is inside the other **cross**: in the usual case, two ways back into one step
  from two branches.
- The ways back of a knot's **outermost** loops (inside no other of the knot) stay taken
  in the whole knot: each is taken at most once, in any order, until the work leaves the
  knot. Leave these arrows out, and the knot falls apart into smaller knots, the loops
  inside; the same rule holds for each of them. Taking a way back starts everything
  inside its knot anew, so an inner loop is gone around once in each pass of the outer
  one, as before.

By hand: `bad` and `no` both lead back to *Do*, and only then can the work go on to the
end. The courses are those with no way back, `bad`, `no`, `bad` then `no`, and `no` then
`bad`: five. Inside an outer loop, each of its two passes has these five: 5 + 5 × 5 = 30.

No scenario can run into itself now: the steps of a circle lie in a smallest knot, and
one of the outermost ways back of that knot is among its arrows (without them the steps
would lie in a smaller knot); it stays taken all around, so it cannot be taken again. A
scenario still ends inside a loop where the only way on is a way back already taken.

**What changes for a reader**: `incident.swim` has 45 scenarios (105 before),
`returns-claims.swim` 165 (129), `agent-guardrails.swim` 32 (30),
`ai-assisted-development.swim` 26 (24), `batch-plant.swim` 6 (6, three of them others);
the covering sets of `ai-assisted-development.swim` (3 to 2) and `batch-plant.swim` (2 to
1) lost the scenario that stopped. A flow whose scenarios never ran into themselves has
the list it had, in the same order (all other samples; 642 of the 900 random diagrams).
Of the scenarios that did reach their end, two kinds are no longer listed. Parts of
parallel work that met at a step of a loop although one had gone around it and the other
had not are in two passes now, and answer the decisions after that step each for itself
(18 of `returns-claims.swim`: the supplier's answer to the first claim no longer stands
for the second). And a course that went around one loop twice with a crossing loop
between, which only the forgetting allowed (in 3 random diagrams of 765 without parallel
work whose lists could be compared in full).

**Limits**: loops that cross have a pass for every set of their ways back, so a dozen of
them (a menu to which twelve items return) are too many visits to read within the default
limit. The list then finds whether an answer still leads to an end by a search from that
answer, and the covering set goes by the arrows of the diagram instead of the visits: at a
decision an answer not taken yet, else the one whose step is the fewest arrows from such an
answer. That set takes every answer too, or says `coverComplete: false`, but it may be
another set than a larger `maxWork` gives. For loops one inside another the empty listing
of point 4 stays. More courses that go on to an end also make some lists longer: the
slowest of the 900 random diagrams takes 0.34 s (0.18 s before), the samples what they
took.

**What the tests hold** in addition: `test/scenarios.test.js`: two ways back into one
step, an incident reopened, two loops that cross inside a third, a loop whose way back
passes a step of its own, an outer way back that frees loops inside it that cross, a menu
of thirty items; in the property on random diagrams, the step of each answer stands after
the decision. `test/sweeps.js`: no scenario of the list or of the covering set runs into
itself, by an answer or by another arrow, on 11 random diagrams (900 in the heavy tier).
Seven parts of the rule and its limits were taken out of the built code one after the
other: the tests failed for six, and the seventh, which nothing needed, was removed.

**Alternatives considered**:
- **Remember a way back in all loops that overlap its own**: it lets a course run into
  itself where loops share no step and still lead into each other (a loop with two ways
  in), and forbids an inner loop its second time where a crossing loop is around it.
- **Take the steps of inner detours into the loop** (every step that leads back to the way
  back's first step without passing its second): the same for loops with one way in, but
  for others an inner loop then holds the outer one, and lists change that had no fault.
