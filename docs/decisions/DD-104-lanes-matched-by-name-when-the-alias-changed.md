# DD-104: Lanes Matched by Name When Only the Alias Changed

**Status**: Current. Extends item 1 of DD-090 (what is compared). Found by a
review: `suiren diff` showed a lane whose alias was
renamed, which is what the VS Code extension's rename of an alias does, as one lane
removed and one added, every step and arrow of it with them, and the drawing had the
lane twice.

**Problem**: DD-090 compares lanes by alias. An alias is how the source refers to a
lane; the drawing shows the lane's name. A rename of the alias alone is a change of the
text that leaves the picture as it was, yet the difference called it a rewrite.

**Decision**:

1. Lanes are matched by alias first, as before: a lane whose alias is in both versions
   is the same lane, its name changed or not (`changed`, `oldName`). An alias that now
   stands for another lane therefore stays a change of that lane's name.
2. Then, among the lanes whose alias is not in the other version, an old lane and a new
   lane with the same name are the same lane, where that name is one such lane's on each
   side. Where two lanes without their alias share the name on either side, or the name
   changed as well, nothing is guessed: one lane removed and one added, as DD-090 does
   with renamed steps.
3. A lane so matched is no change of a lane: its steps and arrows are compared under the
   new alias, and only what changed in them is told. The rename is told in `other`
   (`topic: "alias"`, `name` the lane's name, `old` and `new` the aliases), in the text
   ("lane alias changed: Sales (S → SA)"), and not drawn: without another change the
   drawing is the new version's, byte for byte, and `same` is true.
4. Each removed part is named as the old version writes it (its `id`, `lane`, and the
   steps of an arrow with the old alias), at its place in the old source; added and
   changed parts as the new version writes them. A removed step across lanes (DD-124), also
   as the end of a removed arrow, has all its lanes with their old aliases; until
   2026-12-25 it was named by one lane, or with a new alias among them. Groups of lanes are compared under the
   new aliases, so a group whose member's alias alone changed is no change.

**Consequences**: `DiffTopic` has one more value, `"alias"`. The sweep of known
operations (`test/sweeps.js`) has "rename an alias", whose difference is nothing but the
alias told.

## The order of the lanes of a step across lanes, 2026-12-25

A step across lanes (DD-124) is compared by which lanes it lies across, not by their
order. The parser gives its lanes in the order in which the diagram defines them, so with
the definitions of two lanes exchanged and nothing else, `S+L: Meet` was told as
`changed step L+S: Meet (lanes: S+L → L+S)`, with ids and without. The order is the
diagram's, not the step's: such a step is no change now. As before, the difference says
nothing of the order of the lanes itself, so exchanging two definitions alone gives "No
changes." and the new version's drawing. Where a lane did come or go, the step is changed
as before, and its lanes before and now are each in the order of their own version.

Looked at beside it: a step renamed or moved by its id had the same words added to its
change, and no longer has them; a removed step is told with the old version's lanes, which
is right. In the drawing it has them in the order of the united diagram (since 2026-12-26),
which the layout expects of every step across lanes: with the old order it was cut into one
box for each lane where the new version has them the other way around, on a row that was not
kept free for it. It is one box over its lanes; where the new order has other lanes in
between, the rule of DD-124 holds, a box over each run of its lanes with the tie between
them. A step written with
another first lane (`S+L` → `L+S` in the reference itself) has another home lane and so,
without ids, is still one step removed and one added; with ids it is the same step.
