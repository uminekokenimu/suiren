# DD-076: Groups of Lanes

**Status**: Current. Follows DD-058 (finding 9) and DD-075: the second of the
swimlane features.

**Problem**: A lane says who does a step; nothing said whose lanes belong together.
In most of the samples one border matters more than the others: between the company
and its customer or supplier, between the town hall and the citizen, between the
cloud and the devices in the field. The reader had to know it, or the lanes carried
it in their names (`一次仕入先`, `二次仕入先`, `三次仕入先`). BPMN draws a participant
as a pool with its lanes inside, and every tool for swimlane diagrams has a header
above several lanes.

**Decision**:
1. **A line `group ALIAS, ALIAS = Name` is a group of lanes.** The lanes are named by
   their aliases, separated by commas, and everything after the equals sign is the
   name of the group (commas and the equals sign may be typed in full width: `，` `、`
   `＝`). A group may have one lane. Every line is a group of its own, also when two
   have the same name: outside parties stand at both ends of many diagrams.
2. **The line does not move a lane.** The lanes of a group are defined above the line,
   each on it once and in one group at most, and they stand next to each other in the
   order of their definitions. Each of the four is an error with its place; for lanes
   that stand apart it names the lane in between. The order of the lanes stays what
   the definitions say, in one place.
3. **The names of the groups have the first part of the header band**
   (`LayoutResult.laneGroupHeaderSize`, a part of `headerHeight`): a strip above the
   names of the lanes, 36 px for one line at the default font size, or a column at the
   left of them with horizontal lanes. Each name stands on a thick rule as long as its
   group, as the name of a lane does one step further in (`LayoutResult.laneGroups`:
   `start` and `size` across the flow; each lane has its `group`).
4. **The line between two lanes is solid where a group begins or ends**, and dashed
   elsewhere as before. That is all a group draws below the header: the border is seen
   all the way down, and nothing new lies where arrows run.
5. **A name wraps as wide as the names of its lanes together** (like the name of one
   lane beside horizontal lanes, where more lanes give it more lines and no more
   width). The lanes of a group are together as wide as the widest line of its name
   needs, or as high as its lines beside horizontal lanes; what is missing is shared
   among them. Fitting a width (`maxWidth`) wraps the names of groups narrower with
   everything else.
6. **The suggested order of the lanes keeps a group in one piece** (`laneOrder:
   "auto"`, `suggestLaneOrder()`): up to eight lanes every order is tried, and those
   that take a group apart do not count; beyond that neighbours change places while
   it helps, and a group passes its neighbour as a whole.
7. **Elsewhere**: the generated description lists the lanes of a group under its name
   ("5 lanes (Customer; Our company: Sales, Warehouse, Accounting; Carrier)"), and an
   interactive diagram tells a screen reader the group of each step's lane (English
   and Japanese); the automatic theme has rules for the new elements; the header that
   stays in view in a scroll box holds the names of the groups; the fix of `suiren
   check` that removes a lane without steps takes it out of the line of its group too.
   VS Code highlights the line, completion offers the word and, after it and after
   each comma, the lanes that are in no group yet, and renaming a lane's alias changes
   it on the line of its group.
8. **What stays as it was**: before `=` or `:` the word is a lane's alias (`group =
   Group`, `group: Step`), and a line inside a list is a member, also one that begins
   with the word. A diagram without `group` lines is parsed, laid out, and drawn byte
   for byte as before.

**Alternatives considered**:
- The lanes of a group written inside it (`group Name {` … `}`, or indented) → braces
  are lists, the language has no blocks, and indentation is excluded on purpose
  (DSL.md); a line that names the lanes is like a `link` or a `legend` line
- The group at the lane (`S = Sales / Our company`) → the name of the group written
  once per lane, and one of them misspelled is a second group
- Moving the lanes of a group together when they stand apart → a line further down
  would change the order that the definitions give, and a lane dropped between the
  lanes of a group by mistake would be moved without a word
- A name written again goes on with the group, as it does with a phase → a phase goes
  on because its steps are written in many places; a group names all its lanes on one
  line, and the same name twice is two parties
- `pool` for the word → a pool in BPMN is a participant with rules of its own
  (message flows between pools, sequence flows inside); a group here only says that
  lanes belong together
- A frame around the lanes of a group, or a tint behind them → every arrow that
  leaves the group crosses the frame, a frame takes room on both sides, and the look
  uses no color (DD-026); the solid line between the lanes is on a line that is drawn
  anyway
- The names of the groups turned by 90 degrees beside horizontal lanes, as BPMN draws
  pools → Japanese text on its side (DD-075 has the reasons); the column costs the
  width of the longest name
- A name that wraps like the name of one lane, however many lanes it has → a group of
  three lanes had its name in three short lines above 600 px of room
- Groups inside groups → a strip more per level in every header, for a case that the
  samples do not have; a division of a company with its departments can be said in
  the names
- Only the names of the lanes stay in view in a scroll box, and the names of the
  groups scroll away with the top of the diagram → far down a tall diagram, "Sales"
  and "Warehouse" do not say whose they are, which is what the group is written for;
  the strip costs 36 px of the view (more when zoomed in, see the numbers)
- A check for two groups with the same name side by side → the drawing shows two
  rules and the name twice; nothing is hidden

**Rationale**: A group is a fact about lanes, so it is written where the lanes are
defined, in one line that can be read alone, and drawn where the lanes are named. The
lanes keep their order, their widths (unless a name needs more), and their look; a
diagram gains one strip in its header and loses nothing below it.

**Numbers**: 1,200 layouts of 240 random diagrams with groups, phases, and records
(120 under nine sets of options each, 120 with hostile names; 990 layouts with groups,
1,136 with phases): every group over exactly its lanes and over no other group's, room in the
header for the names of both, and no other invariant broken. In Chromium, 210
drawings with groups (the samples and 30 random diagrams under seven sets of options,
among them other fonts, horizontal lanes, a fitted width, and the suggested order): no
name of a group, a lane, or a phase outside its place. The five samples with groups
only move: everything below the header stands as it did, 36 px lower (the
subcontracting chain 2120 by 1786 px instead of 1750, the move 2507 by 1754 instead of
1718, the IoT rollout 1724 by 1034 instead of 998, and 1191 by 2086 instead of 2050 in
the screen mode), or 90 px further right beside horizontal lanes (the expense claim
1370 by 580 instead of 1280). The lane names that stay in view in a scroll box and in
the previews hold the names of the groups too, so a short view shows less of the
diagram: the IoT rollout zoomed to 195% in a preview 359 px high has 168 px of names
at its top instead of 98. The check of the previews' scroll sync therefore measures
that sample without its group lines.

**Verification**: 101 changes made on purpose to the parser, the header, the widths,
the order of the lanes, the drawing, the description, the check, and the editor's help
are each noticed by a test; four more to the visual check's measure of the names of
groups are noticed by its self-test. The first run left nine unnoticed, and each got a
test: the columns of the aliases after more than one space, the lane named between
two lanes of a group that stand apart (the first of several) and the column of that
error on an indented line, an empty list of groups, the width of the groups' column
at a larger font, the share of each lane when a long word widens a group, the solid
line where a group ends and no other begins, and the cursor at the columns of an
alias on a line that is not the group's. The condition that leaves a line with an
arrow to the flow lines looked unreachable and is not: the label of an arrow may hold
the equals sign (`group S --a=b--> W: x`); such a line has the error of any other flow
line that begins with an unknown word, and a test now holds it to that.
