# DD-061: Trunks Own Their Stretch; a Shared Port Before a Line Through Steps

**Status**: Current. Completes DD-057 (finding 8 and its remaining case).

**Problem** (DD-058, finding 2):
1. The router's grid keeps one owner per element: the arrow that took it last. On a
   trunk (the stretch the arrows of a fan-out bundle share, or the arrows of a merge)
   that owner is one arrow of several. An arrow that may share with that one arrow, for
   another reason, then ran along the whole trunk, beside arrows it has nothing in
   common with: with `A --> B`, `C --> B`, and `C` fanning out to more steps, `A`'s
   arrow followed `C`'s trunk when the last arrow routed on it was the one into `B`.
   DD-057 closed the goals of the search (where a merge may join, where a branch may
   leave); the path between them stayed open. 6 of 2,600 fresh seeds of `richDiagram`
   under the usual options and 3 of 1,500 of `randomDiagram`.
2. A step whose free ports could not reach the grid got no route at all, and the
   arrow was drawn as a direct line through whatever lay between (`richDiagram(1217)`,
   horizontal: a decision with nine arrows).
3. An arrow may cross another step's bar (DD-036). Crossing it on the line of one of
   the bar's ports, it ran where that port's stub would, and a later arrow into the
   port overlapped it.

**Decision**:
1. **A shared stretch belongs to its trunk.** When an arrow takes a grid element that
   an arrow of its bundle or of its merge group holds, the element's owner becomes
   the trunk of what the two share (`trunkOwner()` in `routesearch.ts`): an owner past the
   edges, in that bundle and no merge group, or in that merge group and no bundle.
   The search needs no change: an arrow outside the bundle finds the bundle's trunk a
   foe, whichever arrow came last. Two arrows from the same step to the same step
   (two labels) share both, and their stretch stays an arrow's.
2. **A step with no reachable free port shares a used one.** A shared stub is a
   blemish; a line through steps is not a route.
3. **A bar's port on whose line an arrow crosses the bar counts as taken.**
4. **A step with two kinds of arrows in, or two kinds out, stays out of grids**
   (added after 2,000 more seeds, `richDiagram(3043)`). A step in a packed grid has
   one port in and one out (DD-044), and arrows share a port only when they are of
   one kind (DD-048): `A --> B` and `A <==> B` from a part in a grid left on the same
   stub. Such a step keeps a row of its own (`findPackGroups()` in `packing.ts`);
   branches of a fork side by side and attached records keep their ports and are not
   affected.

Result on 3,000 fresh seeds (18,000 layouts): under the usual options 4 layouts with a
fault instead of 14, none of them a line through steps; the older generator's 6,000
layouts, 1,500 hubs, and 90 diagrams of 60 to 120 steps are clean. No sample changed,
the 1000-part one included.

**What is left**: a bar or decision with more arrows of different kinds than it has
ports, in a single lane, where two arrows share a stub (`richDiagram(505)`: seven
arrows of four kinds at one bar; `richDiagram(1217)`: nine at one decision). As in
DD-057: beyond what a reader can follow, left as is. Labels are DD-063.

**Alternatives considered**:
- A list of all arrows per grid element → memory and a loop in the search's hottest
  comparison; the trunk as an owner costs one table entry per trunk
- Counting arrows per point in the trees and consulting the counts in the search
  (the way DD-057 closed the goals) → the search would need the trees of every group
  and bundle it may meet, not only its own
- Growing a step that has more arrows than ports → a layout rule that would change
  every hub for the sake of diagrams nobody can read

**Rationale**: The fault was one of bookkeeping, not of search: the grid forgot who
shares a stretch. Recording that as an owner keeps the rule in one place (where a
route is committed), leaves the hot loop alone, and treats the two kinds of sharing
alike.
