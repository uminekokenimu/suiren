# DD-057: A Fuzz Campaign over the Core

**Status**: Current.

**Question**: The property tests draw random diagrams from a small vocabulary (plain
steps, decisions, a few shapes, plain arrows). Does the core hold up under the whole DSL,
every option, and stricter invariants?

**Method**: A generator that writes random but valid diagrams using everything the DSL
has (every shape and kind of line, labels, chains, the same-lane shorthand, lists in all
three forms, parallel work, links, legends, comments, blank lines, header words, CRLF,
Japanese and odd names such as `C#`, `Q&A`, `x=y`, `Say "hi"`, `𠮷田`, `👍`), laid out
under the usual options and random mixes of the others (modes, orientation, font sizes
8–24, text metrics, wrapping, `maxWidth`, uniform, even rows, packed groups, lane order,
row height, lane padding, themes, interactive, locale) and rendered. Beyond the existing
geometry checks, each result was held to: finite numbers everywhere; lanes tiling the
drawing; every step inside its lane; stubs on their step's outline; no zero-length,
doubled-back, or collinear bends; well-formed SVG with unique ids, width and height equal
to the viewBox, no `NaN` or `undefined`, every step's words present, tabindex only when
interactive; the same parse with other line endings, trailing spaces, and comments;
`locate()` pointing at the names; `checkDiagram()` findings inside the source;
`suggestLaneOrder()` a permutation; the Markdown and scroll-box wrappers; determinism.
Failures were reduced by removing lines and simplifying tokens until the smallest source
remained.

**Findings and decisions** (about 2,400 layouts over 400 seeds, five rounds):

1. **Arrows drawn as a straight line through steps** (horizontal lanes with fork/join
   bars). The gutters between lanes get routing tracks where the lanes' contents leave
   room, and a bar reaching across the lanes of its branches was counted as content of
   its own lane, so the gutters next to that lane had no tracks. With vertical lanes the
   router found another way round; with horizontal lanes it found none and fell back to
   a direct line. Decision: **bars do not take the gutters next to their lane**; arrows
   may cross bars (DD-036), so tracks through them are fine. Three samples changed: a
   straight branch with its label in `business/subcontracting` (better), a small jog in
   `manufacturing/assembly` (neutral).
2. **The newly free gutter let a short branch take a diamond's side tip** from a longer
   branch that heads that way (`technical/emergency-department`: "unclear" to a step
   below took the right tip, and "yes" to the ward looped around the diamond). Branches
   are routed shortest first. Decision: **a branch that does not head sideways pays for
   a side tip facing another branch's target** (`TIP_FACING_OTHER_COST`), so the tip
   waits for the branch that needs it. The sample is as before.
3. **Sub-pixel diagonals at font sizes other than 14**: scaled lengths (step padding,
   minimum width, the diamond's extra width, bar and subprocess widths) were fractional,
   so steps sat at fractional positions while the router rounds its grid to 0.01 px: a
   stub and its first bend differed by less than 0.01 px. Decision: **scaled lengths are
   whole pixels, and ports are placed on the 0.01 px grid** (pills' round ends and
   diamonds' slants give irrational points).
4. **A decision in horizontal lanes had 8 ports instead of 16**, because the limit for
   ports along a side was made for boxes (keep clear of the corners) and the tall, narrow
   diamond's narrow sides got one port each; with nine arrows at one decision, an arrow
   in and an arrow out shared a tip and overlapped. Decision: **a diamond's slanted sides
   take ports up to 8 px from its tips** in either orientation.
   Also, **two bars in the same row overlapped** when one's branches lay in the other's
   lanes (two unrelated forks): a bar grows across the free cells of its row, and a bar
   did not count as taking the cells it had grown over. Decision: it does, so the second
   bar stops at the first.
5. **Every step in horizontal lanes had 8 ports instead of 16**, for the same reason: the
   spread ports (0, ±16, ±32 px) went to the sides across the flow and the close ones
   (0, ±10 px) to the sides along it, which suits a box lying flat; a step standing on
   end has its long sides across the flow. A step with many arrows (a hub of a screen-mode
   diagram with lane order `auto`) ran out of ports, and an arrow was drawn straight through
   other steps. Decision: **the spread ports go to a step's long sides and the close ones
   to its short sides**, whichever way it lies. The two horizontal samples change a little;
   a tall wrapped step in `technical/ci-cd-pipeline` gains side ports.
6. **A port's stub ended on a grid line inside its own step's clearance.** The grid's
   lines come from the tracks and from every port; a wrapped (taller) step next to a
   step of another lane finds that step's side-port line 3 px below its own bottom, and
   the stub to it ends inside the 4 px clearance, which is no valid point, so the port
   is dropped; a step whose ports are all dropped gets a straight line. The same
   happens to a fork or join bar at large font sizes: the bar is taller, and a step of
   its row in another lane puts a side-port line 3 px beyond the bar's ports, inside
   the bar's clearance. Decision: **a stub passes over a line inside its node's clearance
   that is no usable point** and ends on the next one. This fixed every remaining
   straight-line fallback of the campaign (tight widths, 4 px wrapping, a few default
   layouts with long Japanese names, font size 24 fitted to a width);
   `manufacturing/drive-unit` and `service/billing` change a little.
7. **A fan-in list** (`{` on its own line) whose first member names no lane failed with
   "Invalid node reference": there is no step before the list to take the lane from.
   Decision: the error says so (**the first member of a list that no step leads into must
   name its lane**).
8. **An arrow merging into a step joined a fan-out trunk** (DD-033, DD-039): with
   `A --> B`, `C --> B`, and `C` fanning out to three more steps, the arrow from `A`
   joined `C`'s arrow into `B` (a merge of one kind, allowed) on the stretch where that
   arrow still shares `C`'s trunk with the other branches, so `A` read as leading to
   them too; and the mirror image, a branch of a fan-out leaving its trunk where the
   arrow that laid it already ran with a merge into its own target. Decision: **a merge
   may join another arrow only where that arrow no longer runs with its fan-out, and a
   branch may leave a trunk only where its arrow does not yet run with a merge** (trees
   count the arrows through each point; join and branch goals leave out the points two
   or more arrows of the other kind of sharing pass). No sample changes.
9. **A loop into a fork or join bar shared the column drop of a plain arrow into it**
   (at a small font with wide text): arrows into a bar from one column share their drop,
   and the group that may share did not tell a loop, drawn dashed (DD-014), from a plain
   arrow. Decision: it does; a loop keeps its own drop.
10. Two differently labeled arrows between the same two steps, with a label wider than
   the gap, put the label over a step in an early round; it does not reproduce after the
   fixes above (the layout widens the gap when a label would cover a step).

**Kept**: the generator (`richDiagram` in `test/generators.js`), the stricter invariants
(`checkLayout` now includes them; `xmlProblems` and `svgProblems` in
`test/invariants.js`), a heavy-tier test over 80 seeds and five option sets each, a
fast-tier sample of 6 seeds, and regression tests for findings 1–6, 8, and 9 in `routing.test.js`. The last round over the
first 400 seeds (about 2,400 layouts) found nothing; 400 further seeds, 120 long chains,
120 wide hubs, and 40 diagrams of 60–120 steps found two things left for later:
- (Closed by DD-061.) A merge arrow can still run along the stretch where another arrow of its merge group
  shares a fan-out trunk, when the search finds that stretch on its own rather than
  through the join goals of finding 8 (arrows of one merge group are not foes to each
  other anywhere). Three of the 400 further seeds; the cure is a per-stretch count of
  the arrows on a trunk in the occupancy, so that a trunk shared by two branches is a foe
  to every arrow outside the fan-out.
- A decision with nine or more branches of mixed kinds (plain, thick, two-way) runs out
  of free tips and two arrows of different kinds leave by one tip and overlap on the stub
  (three of 120 wide hubs). Branches of one kind bundle past six (DD-048); mixed kinds do
  not, and nine branches of mixed kinds at one decision is beyond what a reader can
  follow anyway. Left as is.
The random diagrams of the older generator still pass unchanged.

**Alternatives considered**:
- Sorting the router's branches by length descending → changes every layout; the tip
  cost touches only diamonds whose branches disagree
- Rounding the router's grid less (exact positions) → the grid merges near-duplicate
  lines on purpose (DD-044); whole-pixel lengths are the simpler contract
- Keeping ports off a diamond's slants near the tips → the vertical case already uses
  them (offsets up to 32 px on a 120 px diamond)

**Rationale**: Random diagrams over the whole DSL and every option reach the corners
that samples do not: horizontal lanes with bars, nine arrows at one decision, font sizes
that make fractions. The fixes are small and general, and the generator and invariants
stay in the suite so the corners stay covered.

**Note, 2026-12-27**: `checkLayout` also refuses an arrow that closes no loop and runs against the
flow (its two steps may share a row), a label more than four heights of its font from its own line,
and a fork or join bar off its own lane or beyond the lanes its arrows join. Given the parsed content
as its third argument, it refuses a missing or extra line; a result alone does not say which arrows
it should hold. `test/oracle.test.js` damages good drawings and expects each to be refused.
`test/heavy/sharing.test.js` asserts that diagrams of 60 and 80 lanes, in which every arrow crosses
most of the others, have no two unrelated arrows on one stretch
([DD-154](DD-154-room-only-where-lines-are-missing.md)).
