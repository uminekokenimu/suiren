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
