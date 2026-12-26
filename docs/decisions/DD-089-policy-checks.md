# DD-089: Policy Checks on a Diagram

**Status**: Superseded by DD-135: the policy checks were removed in 0.3.0. Option B2 of DD-054 (finding 4; 2026-11-24):
rules as data beside the diagram, a witness for a violation, names that are not there as
errors, a core module on the parse result with bounded work, a command with text in two
languages and JSON, and rules for the two samples of DD-054.

**Problem**: A diagram that people approve carries promises: "every way to *Deploy*
passes the release approval's *yes*", "every high-risk operation waits for a person".
Nothing held a diagram to them. When someone adds a hotfix arrow that skips the
approval, the drawing still looks right, the check finds nothing (the arrow is well
formed), and the promise is gone without a word. An agent's process drawn by an agent
(DD-054 B5) needs the same guard before a person approves the picture.

**Decision**: a core module `policy.ts` (`readPolicy`, `checkPolicy`, `policyText`,
`PolicyError`) and the command `suiren policy rules.json file.swim`.

1. **Rules are data beside the diagram**, as DD-054 asks of every binding: which steps
   are gates, which are high-risk, and which lanes are people is not drawn, it is said in
   a JSON file (for the API, the same value). Lanes are named by their aliases and steps
   as written in the diagram (`ALIAS: Name`, the shape markers kept or left out, a colon
   in full width as the parser takes it):

   ```json
   {
     "rules": [
       {
         "name": "Every way to the deployment passes the release approval's yes",
         "kind": "must-pass",
         "to": { "steps": ["CI: Deploy"] },
         "pass": { "steps": [{ "step": "RM: <Approve the release?>", "answer": "yes" }] }
       },
       {
         "name": "AIエージェントの分岐はすべて人へ渡る矢印を持つ",
         "kind": "branch-to",
         "decisions": { "lanes": ["AG"] },
         "to": { "lanes": ["U", "HA"] }
       }
     ]
   }
   ```

   A **set** of steps (`from`, `to`, `pass`, `decisions`) has `steps`, `lanes` (every
   step of each), or both. A step is a text, or `{ "step", "answer" }` in `pass` and
   `from`, where the answer is the label of one of the decision's arrows. A rule may have
   a `name`; without one it is "rule 1", "rule 2", ... in the order of the file.
2. **Two kinds**, which carry the cases of DD-054:
   - **`must-pass`**: every way from a start to a step of `to` passes a step of `pass` or
     takes an answer of `pass` (the decision's arrow with that label; the decision alone
     is passed by any of its arrows). A **way** is what it is for the scenarios: arrows
     with a head, a two-way arrow from its first step to its second, lines without a
     head no ways; the code is shared (`waysOut()` in `scenarios.ts`). The ways begin at
     every step of type start, at every step that nothing leads to (an arrow to itself
     does not count), and where there is neither (a circle) at the first step written.
     That is more than the starts of the scenarios, which leave out a loose step where
     the diagram has a start: here a hotfix written as a new step that nothing leads to
     is a way to *Deploy*, and must count. With **`from`** the ways begin at its steps
     instead, along the answer where one is given, and a way that comes back to a step
     of `from` ends there, because coming back begins a new way: in
     `agent-guardrails.swim` an operation rated high that a person refuses goes back to
     the agent, which chooses the next operation, perhaps a low one; that is another
     operation, and "every operation rated high passes the approval" holds. For `from`
     without an answer the rule changes nothing (the rest of such a way is a way from
     that step too). A way may be a single step: a start that is in `to` and not in
     `pass` breaks the rule. A violation gives one **shortest** way that does not pass,
     as step IDs (`ALIAS:Name`), with the labels of its arrows (null without one), found
     by a breadth-first search from the starts in the order written, the arrows in the
     order written. Parallel parts are ways of their own: a gate in one part of a fork
     does not cover the other part, because a join in this language is not known to wait
     for both; the gate goes after the join.
   - **`branch-to`**: every decision among `decisions` (its steps, and the decisions of
     its lanes) has an arrow to a step of `to`: "every decision of the AI has a way to a
     person". An arrow, not a way: a person two steps away is not the decision handing
     over. A violation gives the decisions without one.
   - **Loops**: "every loop has a way out or a limit (a timer or a decision)" is not
     built. It names nothing beside the diagram (no lane, no step), so it is a property of
     every diagram, which is what `suiren check` is for, and `closed-loop` (DD-085)
     already notes a loop that no arrow leaves. The one case it would add is a loop left
     only through a plain step or a bar, which sends the work out and around the loop
     forever; of the 44 loops (groups of steps that lead to each other) in the 40
     samples, every one with a way out is left by a decision, so it finds nothing. A
     timer in a loop is no limit by itself: without an arrow out the loop goes on after
     the wait, and with one, `closed-loop` sees the way out. Should the plain-step case
     prove real, it is a note of the check, not a rule.
3. **A name that is not there is an error, never a rule that holds**: an unknown lane
   (with a hint when the name is a lane's display name: "lanes are named by their
   aliases (C = Customer)"), an unknown step (with a hint at a step of that lane written
   in other capitals), a step without its lane, a lane without steps, an answer the
   decision does not have (its answers listed), an answer of a step that is no decision,
   an answer outside `pass` and `from`, a step of `decisions` that is no decision, a
   `decisions` set without a decision, a rule of an unknown kind or without one, a
   missing field, an unknown field (a typo `pas` is not ignored), a set without steps
   and lanes, an empty list of rules. Every problem is told, each naming its rule and
   the thing (`rule "approved", to: no step "Deploy" in lane CI (CI)`), in one
   `PolicyError` with `problems`. `readPolicy` checks the form without a diagram; the
   command reads the rules file once and stops on its errors before any diagram.
4. **Limits** (DD-073): one budget of work, `maxWork` (default 1,000,000), counted in
   steps and arrows looked at, covers all rules of a check; a rule that the budget does
   not let finish, and every rule after it, is `unchecked`, never holding, and the
   command exits with 1 for it. Finding the names first costs work that grows with the
   entries of the rules, not with the diagram (lanes, steps, and answers are looked up),
   so a large file of rules is read in full before the budget applies. A limit that is
   not a whole number of 1 or more is a `RangeError`. A rule over the 1000-part machine
   (1,110 steps, 2,121 arrows) takes 5,455 units.
5. **The command**: `suiren policy rules.json file.swim...` (also `-` for standard input
   and Markdown files, block by block, as `scenarios` reads them) prints for each
   diagram its name (a block: the file and its first line) and a count ("all 2 rules
   hold", "1 violated of 2 rules"), then each rule (`holds:`, `violated:`, `unchecked:`)
   and, for a violation, the way step by step with its lanes' names and the labels of
   its arrows ("→ hotfix"), or the decisions. `--locale ja` writes the generated words in
   Japanese ("ルール 2 件のうち 1 件が成り立ちません", "違反：", "通らない道筋："). `--json`
   prints an array, one entry per diagram: `file` (and `line` for a block) and
   `results`, each `{ name, kind, status }` with `way` and `labels`, or `decisions`, for
   a violation; an error is `{ file, line, column, error }`, `{ file, error }` for the
   rules file or names that are not there. Exit 0 when every rule holds on every
   diagram, 1 when one is violated or unchecked or an input cannot be read, does not
   parse, is not JSON, or names what is not there, 2 on wrong usage (no rules file, no
   diagram, `-` twice, `--cover`). No new flag; `--json` and `--locale` now apply to
   `policy` too. Watching (`-w`) runs again when a diagram changes, with the same rules.

**Its own command, not part of `check`**: `check` finds likely mistakes in any diagram
from the diagram alone, and its findings have places in the source and fixes; a policy
needs a second input, says what one organization promises about one process, has no
place in the source to point at (a missing approval is an arrow that is there, or a gate
that is not), and its witness is a way, not a line. Its failure is also of another
weight: a warning of `check` is a hint, a violated rule is a broken promise, and CI may
want one and not the other. A flag `--rules` on `check` would mix two outputs, two JSON
shapes, and two meanings of exit 1 in one command.

**Measured**: the rules of the two samples hold (two each); with the hotfix arrow of
DD-054 (`AI: Implement with tests --hotfix--> CI: Deploy`) the first rule of
`ai-assisted-development.swim` breaks with the way *Issue written*, *Draft the plan*,
*Check the diagram*, *Plan approved?* (yes), *Implement with tests* (hotfix), *Deploy*,
and the second still holds. No sample's drawing changed.

**What the tests hold**:
- `test/policy.test.js`: `must-pass` on hand-checked diagrams: a hotfix arrow and its
  way, a decision passed by any arrow and an answer only along its arrow, a way around a
  loop and out past the gate, parallel parts (a gate in one part, then after the join),
  two starts, a loose step in a diagram with a start, a circle, an arrow to itself, sets
  of several steps and of lanes, a start in `to`, `from` along an answer (holding, a way
  that comes back and ends, without the answer, from a plain step, a way back to its own
  decision), lines without a head and a two-way arrow; `branch-to` holding and violated,
  by lanes and steps, an arrow and not a way. Every error of decision 3, all problems
  of one check together, the shape markers and a colon in full width, a renamed step.
  The rules of both samples, the hotfix arrow and its way, a bypass and a decision
  without a person in the Japanese sample. On 150 small random diagrams (every kind of
  head, decisions with labels, starts and none) the result against a brute-force search
  of every simple path: the rule holds exactly when no path skips it, and the witness
  is one of the shortest paths that skip, with its labels; on 30 random diagrams of
  `richDiagram` (plain, hostile, phases and records, notes and marks, groups) a witness
  is a real way from a start that avoids its lane, and the decisions named are exactly
  those without an arrow, the same source giving the same results. The limits: one
  budget for all rules, the rules after a cut `unchecked`, 2,000 rules over a lane of
  1,000 steps stopped part way, the 1000-part machine within 50,000 units, limits that
  are not whole numbers. The text in both languages (holding, violated, unchecked, one
  rule, the labels). The guide's section: its rules are the first sample's file, and its
  outputs are what the command prints. The exported names.
- `test/cli.test.js`: the text and the exit codes, Japanese, JSON, the blocks of a
  Markdown file (one indented) named by their first lines, standard input in-process
  and as a program, rules that are not JSON, not well formed (text and JSON), or name
  what is not there, a diagram that does not parse and a missing file after them, the
  usage errors, the help's line, watching.
- `test/boundaries.test.js`: `policy.ts` imports only the types, the ways of
  `scenarios.ts`, the reading of a name of `parser.ts`, and the type of a locale.
- `test/docs.test.js`, `test/llms.test.js`: the subcommands and flags of the help are
  those of `docs/GUIDE.md`, and the guide for language models names only those.

**Alternatives considered**:
- **Rules in the diagram** (a line `gate RM: Approve? yes before CI: Deploy`, or a mark
  on a lane `person HA`): one file, but the drawing would carry what DD-054 keeps out of
  it (who is a person, what is risky, which tool a step may use), a reader of the
  picture would see syntax that draws nothing, and every organization would want its
  own words. The bindings stay beside the diagram until they prove the same everywhere.
- **A query language** (paths as regular expressions over steps, temporal logic, a
  small Datalog): every rule of DD-054 is one of two shapes, and a language would need a
  parser, its own errors, and a guide, for rules that a person writing them in a review
  wants to read at a glance. Two kinds with fields are checked by JSON tools and read by
  anyone; a third kind can be added when a case needs it.
- **Part of `check`** (a flag `--rules`): see above; two inputs, two kinds of failure,
  and two JSON shapes in one command.
- **Ways as scenarios** (a rule holds when every scenario that reaches *Deploy* takes
  the approval's yes): it would read a join as waiting for every part, which the
  language does not say, and it inherits the scenarios' limits, so a rule could be cut
  where a search of ways is linear. Ways are the safe reading: a rule that holds on ways
  holds on scenarios.
- **The scenarios' starts** (a loose step is no start where there is a start): the
  hotfix most likely to be added is a new step that nothing leads to, and a guarantee
  must not miss it.
- **Every witness** (all ways that skip, or all shortest): the number of ways grows as a
  power of the decisions; one shortest way is what a person follows on the drawing to
  see the hole, and once it is closed the next check gives the next.

**Rationale**: The rules say what the diagram cannot: which lane is a person and which
step a gate. Two kinds cover the cases that DD-054 found, a way is the scenarios' way, a
witness is a way a person can follow on the drawing, and a name that is not there stops
the check instead of letting it pass, which is the failure that matters for a guarantee.

**Verification**: 46 changes made on purpose to the built code, the samples' rules, and
`docs/GUIDE.md`, each run against the tests it aims at; 45 seen failing and then undone.
To `policy.js` (34, one through the shared `waysOut` of `scenarios.js`): lines without a
head read as ways, an arrow to itself counted as leading to a step, loose steps not
starts, no first step for a circle, a step of `pass` not stopping a way, answers of
`pass` ignored or every arrow of their decision passing, a step where ways begin along
an answer not ending a way that comes back (the search then went around a circle of its
own steps and the tests hung until they were stopped), a start in `to` not a way, every
arrow of a `from` decision taken, the labels of a way one short, `branch-to` asking
every arrow instead of one, plain steps of a lane as decisions, the work of the search
not counted, a cut rule holding, a limit of 0 taken, and each error and hint of decision
3 (an answer not there, an answer of a plain step, a lane without steps, the display
name, other capitals, no decision, a plain step among the decisions, "no decision" told
after an unknown lane, a lane named twice told twice, an unknown field, an answer out of
place, an empty set, empty rules, the shape markers, a colon in full width), and three
to the text (the labels, one rule, the Japanese count). 7 to `cli.js`: the exit status
of a violation, rules with errors still checked, their JSON, the line of a block, the
usage message, watching that treated the rules as a diagram, standard input twice. 2 to
`docs/GUIDE.md` (the hotfix's output, the subcommand's line) and 2 to the samples'
rules. Unseen: the words of `policy` in the cell of `--json` in the guide's table of
flags, which the tests hold to the help by the flags' names only. The same check also
found a flag that marked the rules after a cut, which no test could tell from its
absence: a spent budget stops every later rule at its first step anyway, so it was
removed.
