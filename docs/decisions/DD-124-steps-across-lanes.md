# DD-124: Steps Across Lanes

**Status**: Current (2026-12-20); the scenarios and policies it names left with DD-135

**Context**: Work that several actors do together (a joint review, a meeting) and a
system that several departments share in a system map had no form: a step stood in one
lane, and writing it in each lane made several steps with arrows between them. A fork
or join bar already reaches across lanes, but it is no step with a name.

**Decision**: **A step may be written with the aliases of several lanes, `S+L+C: Name`,
and is drawn as one box over those lanes.**

- Form: a list, not a range (`S..C`), so that the step says who takes part and
  reordering lanes cannot change its meaning. `+` or `＋`; a part that is not a defined
  alias leaves the text a name, so no existing diagram changes meaning. The home lane is
  the first one written; the id is `S:Name`. The step is written with all its lanes, in
  any order, every time it is named: arrows, lists, `note`, `mark`, `link`, and the steps
  of the rules of `suiren policy`.
- Rules: the lanes need not stand next to each other. In `A+C: Name` with a lane `B`
  between them, the step belongs to `A` and `C`; `B` is a lane in between. Only a plain
  step, a subprocess, a data store and a document may lie across lanes (the answers of a
  decision across lanes would be ambiguous; the other shapes are small icons). The same
  name with only some of its lanes (one lane alone, or another set that shares a lane) is
  an error that names both lines and says what to do: write all its lanes there too, or
  give one of the two steps another name (`spanLanes`). A step of that name in a lane it
  does not cover, a lane in between included, is another step. The lanes of a group
  still stand next to each other.
- Layout: one row, the first free in every lane from its first to its last, the lanes in
  between included; no grid of equivalent steps holds it. The box reaches from half a
  step before the first lane's line to half a step beyond the last one's; only those two
  lanes get room for it, a normal step's width beside them, so a long name does not widen
  the lanes. Across vertical lanes the name wraps at the width of the box (of each box,
  below), less the padding, as the lanes stand before any retry widens them;
  the row is as tall as the lines. Across horizontal lanes the box is a step wide and the
  name wraps as for a step; in uniform mode too.
- Drawing: with its lanes next to each other, one box. With lanes in between, a whole
  box over each run of its own lanes that are neighbours, each with the name (wrapped at
  its width), number and note, the sign of a link and the badge of a difference; the
  step's height is that of the narrowest box's lines. Between two boxes a tie: two
  parallel lines, each 1 wide and 5 apart about the middle of the row (upright with
  horizontal lanes), from the side of one box to the side of the next, each on the middle
  of a row (or column) of pixels; no heads, no fill, no dashes. It lies under the arrows
  (`suiren-span-under`, `suiren-span-tie`) and ranks below every arrow: where an arrow's
  line crosses it, both its lines leave a gap of half width 6, one more than between
  arrows, as two thin lines beside an arrow 1.5 wide look cramped at 5 (`tiePieces`,
  `linemarks.ts`); an arrow never gets a gap or a patch because of a tie. The boxes are
  `parts`, the stretches between them `joins`
  (`max(8, min(14, round(0.3 × the box's shorter side)))` thick, centred on the row),
  present only when the step has a lane in between. Two boxes each carry their name, and
  the tie says that they are one step; it is weak on purpose, since the same name on the
  same row already says most of it, and it has two lines so that it is never taken for
  an arrow of any kind (dotted, the dashed loop, the line without a head).
- Colour key `spanTie`, the weakest line of the drawing, clearly weaker than the arrows
  and stronger than the separators between lanes: light and classic `#a8b1bb` (2.2 to 1
  on white), dark and classic dark `#454d57` (2.2 to 1 on `#0d1117`), monochrome
  `#000000`, forced colours `GrayText`; `auto` follows both themes, `colors` sets it. It
  is below 3 to 1 on purpose: it carries no information of its own, as the boxes, their
  names and their row already say which lanes the step covers, and the texts for screen
  readers name all its lanes ("Across 2 lanes: Sales; Finance."; a lane in between is
  not named, nor the tie).
- Routing: an arrow between the step and a step of a covered lane meets it over that lane
  (extra ports around that step's line); between two such steps, over the lanes both
  cover; to a step beside it, over the lane at the end that faces the step. When no port
  there is usable, every port is offered. Arrows meet the boxes only; a step of a lane
  in between meets the box nearest that lane, and of two as near the earlier
  (left, or top with horizontal lanes). Each stretch between two boxes is a fork/join bar
  to the grid (DD-036): points inside it take no
  bend and end no stub, segments along it are blocked, an upright crossing costs as much
  as crossing an arrow (25) and 200 more outside its middle (0.3 to 0.7;
  `tieEdgeCost`), where the arrow could be taken for the end of a box, and the step's
  own arrows do not cross it. Labels avoid the whole reach.
- Lane order suggestion: an order that parts lanes written together costs Infinity, as
  one that parts a group; lanes written apart may stay apart at a cost of one per lane in
  between. Beyond eight lanes (swaps of neighbours) the lanes of such a step keep their
  places. `withLaneOrder` puts its lanes in the new order.
- Differences: a step that gains or loses a lane is one changed step with the aspect
  `lanes` (`oldLanes`, `lanes`), written `lanes: S+L → S+L+C` / `レーン S+L → S+L+C`; the
  union drawing shows it over its new lanes with the changed badge. A removed lane that
  would stand among its lanes moves out of them in the union; a present lane in between
  keeps its place. A renamed alias renames the covered lanes too.
- Scenarios name the step with the names of all its lanes (`Sales + Legal: Review`,
  `Sales＋法務：Review`). Policies: the step belongs to every lane it covers (`lanes:
  ["L"]` holds it), so an arrow from a decision to it reaches each of its lanes; a rule
  that names a part of its lanes is refused as the parser refuses it. Checks: names
  written two ways are looked for in every lane it covers, with one finding for two such
  steps over the same lanes; the check for empty lanes counts a covered lane as used.
  Wherever the tool names such a step (errors, findings, differences, policies,
  scenarios), it names all its lanes.
- Browser helper: `node.lanes` gives the lanes from `data-lanes`; click, Enter, Space
  and the arrow keys work as for a step. Texts for screen readers name all its lanes.

**Consequences**: A drawing without such a step is the same byte for byte (the router
gets the lanes only when one exists), and one without a lane in between has no tie in its
SVG. Random diagrams with such steps are held to invariants of
their own in `test/invariants.js`: `richDiagram(seed, { spans: true })` from seed 7001,
and with lanes in between `{ spans: true, far: true }` from seed 7501, in
both orientations and the `auto` theme. The VS Code extension highlights every lane of
`S+L+C:` and the `+` between them (`lane-span-ref`), renames a lane's alias inside
the form too, completes the lanes after a `+` and the steps after `S+F:` that have
exactly these lanes, and lists the step in the outline of each of its lanes; the error
for a part of a step's lanes has no quick fix. Passing arrows still run along the box's
row in crowded diagrams.

**Alternatives considered**:
- The short form `C: Name` for a step written `S+L+C: Name` elsewhere: the part before
  the colon must say where a step is, and with it a line `C: Name` did not tell whether
  the step was C's own; identity leaned on the name alone, so when `S+L+C` became `S+L`
  a line `C: Name` silently became a second box of the same name in lane C.
- Lanes that must stand next to each other: the only way out was to reorder the lanes,
  which should be the same in every diagram of a set, and three departments that work
  together two by two can never all be neighbours.
- For what lies between two boxes: a thin band with the box's stroke, drawn over the
  arrows and cut where one crosses (hard to read where things meet); a quiet strip of
  tint (heavy under crossing arrows); one dashed line or a chain line (both blend with
  dotted arrows); cut sides on the boxes (plain when enlarged, lost when the drawing is
  small, and the side of every shape would have to be drawn anew); the outline of the one
  box in dashes (the loudest).
- One box over the whole reach, solid over its own lanes and pale (a fill fading to a
  tint, a dashed outline) over the lanes in between: it shows its name once for every
  run of lanes although it is one box, and the pale stretch reads as a thing of its own
  where no arrow crosses it.
- Routing to a target beside the box and rows below, against seeds 7001-7060 (crossings
  1675, bends 2513, length 995994): only the end facing the target (bends +1); meeting
  points near that end (crossings +10 to +16); only top and bottom for a target rows away
  (crossings -18, bends +55); a cost on the sides (30 to 250: crossings +2 to +6, bends
  -6 to +55). None was better in every number.

**Note, 2026-12-27**: a word wider than a line of the box is broken there
([DD-155](DD-155-a-long-word-in-the-box-of-a-step-across-lanes.md)); it ran out of the box.

**Note, 2026-12-27**: in the union of two versions a group of lanes wins over a step across lanes: a removed lane
that moves out from among a step's lanes does not stop inside a group, it moves on behind the group (DD-090).

**Note, 2026-12-27**: a removed lane that moves out from among the lanes of one step can come to stand among those
of another; it moves on until it stands among the lanes of no step and no group, in whatever order the steps are
written. It stops at the first such place to the right of where it stood.
