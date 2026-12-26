# DD-103: Policy Rules over Several Diagrams

**Status**: Superseded by DD-135: the policy checks were removed in 0.3.0. Found by a review.

**Question**: `suiren policy rules.json doc.md` applied every rule to every
```` ```swimlane ```` block, so a design document with a second, unrelated diagram
always failed ("no lane C"). Rules beside a design document are the stated use of
DD-089, and such documents usually have more than one diagram. The review proposed a
new field that names the block a rule is for. Can the names decide without it, and
does the same hold for several `.swim` files given at once?

**Decision**: the names decide; no new field.

- The diagrams of one command are one set: every block of every Markdown file and every
  `.swim` file (and `-`). A rule **applies to the diagrams that have every lane it
  names**, in `lanes` and as the lane of each step (`policyLanes()`).
- A rule that **no diagram has all the lanes of** is an error, never a rule that holds:
  it is checked on the diagrams that have the most of its lanes (with none of them
  anywhere, on all), where its names are errors as before ("no lane "X""). So a
  misspelt alias is still caught, and a single diagram gets exactly the errors it got.
- In a diagram that a rule applies to, a step or an answer it does not have is an
  error, as before: renaming a step cannot switch a gate off.
- A diagram that no rule applies to says `no rule applies` (`results: []` in JSON) and
  does not fail.
- Every result carries `rule`, its number in the rules file from 1, since a diagram may
  now get rules 2 and 3 alone; `checkPolicy` takes `rules` (numbers) to check some of
  them, and errors keep the rules' own numbers.
- Several `.swim` files work the same way, which also lets one rules file serve a
  folder of diagrams. `--watch` therefore runs the whole check again when any of its
  files changes, not that file alone.

Lanes, not steps, decide, because a step is what a person renames: if a rule applied
only to diagrams with all its steps, renaming `Deploy` in one diagram would quietly
take the rule off it. Lane aliases are short and rarely renamed; a diagram that keeps
the lanes keeps its rules.

**Limits**: two diagrams that share the lanes of a rule both get it; a rule meant for
one of them alone then needs a lane the other does not have, or the diagrams belong in
separate commands. Renaming a lane's alias in one of two diagrams that both had the
rule takes the rule off that one silently; the other still holds it. A field naming the
block (the review's proposal) would cover both, and remains the smallest addition if
they turn out to matter.
