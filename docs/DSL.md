# DSL Syntax Specification

## Design Principles

1. **Simple**: Few things to remember
2. **Unambiguous**: One way to write each construct
3. **Diff-friendly**: One definition per line for clean Git diffs
4. **Not verbose**: Avoid repetition (lane aliases, the same lane carried over, lists)
5. **Readable**: Text should evoke the diagram
6. **Extension-safe**: Future features won't break existing syntax

## Basic Syntax (Phase 1)

### Full Example

```
swimlane

# Order Processing

# Lane definitions
A = Customer
S = Sales
W = Warehouse
AC = Accounting

# Order flow
A: Submit Order --> S: Receive Order
S: Receive Order --> S: <Check Stock>

# In stock
S: <Check Stock> --Yes--> W: Pick Items
W: Pick Items --> W: Ship
W: Ship --> A: Receive Package

# Out of stock
S: <Check Stock> --No--> A: Backorder Notice
A: Backorder Notice --> A: Cancel or Wait

# Billing
S: Receive Order --> AC: Create Invoice
AC: Create Invoice --> A: Receive Invoice
```

### Syntax Rules

| Element | Syntax | Example | Rendered as |
|---------|--------|---------|-------------|
| Lane definition | `ALIAS = Display Name` | `A = Customer` | Lane header |
| Node (normal) | `LANE: Node Name` | `S: Receive` | Rectangle |
| Node (decision) | `LANE: <Node Name>` | `S: <Check Stock>` | Diamond |
| Connection | `-->` | `A: Order --> S: Receive` | Arrow |
| Labeled connection | `--Label-->` | `--Yes-->` | Arrow with label |
| Kinds of lines | `..>` `==>` `---` `<-->` | `A: Data ..> B: Store` | Dotted, thick, without a head, heads at both ends; see [Kinds of Lines](#kinds-of-lines) |
| Chained connections | `NODE --> NODE --> NODE` | `A: Order --> S: Receive --> W: Ship` | One arrow per `-->` |
| A statement over several lines | An arrow at the end of a line | see [Long Statements](#long-statements) | As if the next line stood behind the arrow |
| Same lane | A node without `ALIAS:` | `S: Receive --> <Check> --> W: Ship` | `<Check>` is in lane S, like the node before it |
| List | `NODE --> {` … `} --> NODE`, one member per line | see [Lists](#lists) | An arrow from and to every member |
| Standalone node | `LANE: Node Name` on its own line | `S: Archive` | Node without arrows |
| Phase | `phase Name` on its own line | `phase Day 1` | A band across all lanes with its name, for the steps written below the line; see [Phases](#phases) |
| Group of lanes | `group ALIAS, ALIAS = Name` on its own line | `group S, W = Our company` | The name above the lanes of the group, on a rule as long as the group; see [Groups of Lanes](#groups-of-lanes) |
| Note | `note LANE: Node Name = Text` on its own line | `note S: Receive = Within 3 days` | The text under the step's name, smaller, below a hairline; see [Notes on Steps](#notes-on-steps) |
| Emphasis | `mark LANE: Node Name` on its own line | `mark W: Pick` | A thick outline and a bold name; see [Emphasis](#emphasis) |
| Title | `title Text` on its own line | `title Order processing` | The title in bold at the top left, above the lane names, and the diagram's accessible name; see [A Visible Title](#a-visible-title) |
| Step numbers | `swimlane numbered` on the first line | `swimlane numbered` | `1.`, `2.`, … in bold before the names of the steps; see [Step Numbers](#step-numbers) |
| Id of a step | `ids` on its own line before the first step, then `LANE@5: Node Name` and `@5` | `S@5: Receive --> W: Ship` | Nothing: an id is never drawn; see [Ids of Steps](#ids-of-steps) |
| Comment | `#` at line start, or ` # ` after content | `A: Order --> S: Receive  # first step` | Ignored |

### Rules and Limits

- **Lane aliases** are ASCII identifiers: a letter or `_`, then letters, digits, or `_` (`A`, `Sales`, `my_lane`). Display names and node names may use any characters, including Japanese.
- **Define lanes before use.** A line that references a lane alias must come after the lane definition.
- **Inline comments** start at `#` preceded by whitespace and followed by whitespace or the line end. `Item #1` and `C#` stay part of the name. In `A: Ticket # 42 --> B: Fix` the arrow is in the comment, and the check notes it (`arrow-in-comment`): write `#42`.
- **Avoid `--` in node names**: `--` starts an arrow as soon as an arrow end (`-->` or
  `---`) follows on the line, so `A: Pre--check --> B: Go` is read as the step `Pre`,
  the label `check`, and the step `Go`. A name with `--` stays whole only where no
  arrow follows it. The same holds for `..` and `==` with the dotted and thick arrows,
  and a `<` right before an arrow makes it two-way. Lane display names may contain
  anything, `--` included (DD-059).
- **Control characters** that come along with pasted text (a vertical tab, the line
  separator U+2028) are read as spaces.
- **A name shows something.** A name made only of characters that show nothing (a
  zero-width space, a joiner, a variation selector, a Hangul filler; with or without
  blanks) is a missing name, for a step, a lane, a phase and a group, and likewise a
  missing text for the title, a note, a link and the legend. Beside characters that show,
  they are part of the name or the text.
- **Duplicate connections** (same source, target, and label) are drawn once.
- **Shape markers** (see Node Shapes) wrap the whole name; two different shapes for one node are an error.
- Lines may end with a line feed, a carriage return and a line feed, or a carriage return alone (`\n`, `\r\n`, `\r`), also mixed in one text (DD-073). The `swimlane` header line is optional.
- **Orientation**: `swimlane horizontal` as the first line draws lanes as rows (names at
  the left, flow from left to right); `swimlane vertical` or no word is the default
  (DD-043). The `orientation` option and the CLI flag `--horizontal` override it.
- **Mode**: the first line may also name where the diagram is read (DD-049):
  `swimlane document` (the default), `swimlane screen` (one step per row, rows the same
  distance apart, the width fitted to a screen, connectors for arrows longer than a
  screen), or `swimlane overview` (packed groups side by side, narrower text; never
  larger than `document`, DD-126). The words come in any order and case
  (`swimlane horizontal screen`, `swimlane Screen vertical`);
  naming the mode or the orientation twice is an error. The `mode` option and the CLI
  flag `--mode` override it, and every other layout option overrides the mode's defaults.
  The `defaultMode` option (used by the VS Code extension's setting) applies only where
  the first line names no mode (DD-052).
- **Step numbers**: the word `numbered` on the first line, in any order and case with
  the others (`swimlane horizontal screen numbered`), numbers the steps (DD-079); writing
  it twice is an error. The `numbered` option and the CLI flag `--numbered` override it.

### Node Identity

Nodes are identified by the combination of lane alias and node name. The same name within the same lane refers to the same node. This enables natural merge after branching:

```
S: <Check> --Yes--> W: Pick
S: <Check> --No--> S: Notify --> W: Pick  # merges at Pick
```

Loops back to an earlier step are allowed, for example a rework cycle:

```
D: <Approve?> --No--> R: Revise --> D: <Approve?>
```

The order of lines decides what counts as the main flow: the first path written from the entry node points downward, and the edge that closes a loop is drawn back upward.

If any reference to a node uses the decision form `<Name>`, the node is drawn as a decision; `S: Check` and `S: <Check>` are the same node.

### CJK Support

Lane names and node names fully support Japanese and other CJK characters:

```
A = お客様
S = 営業部
A: 注文送信 --> S: 注文受付
```

A lane's alias takes half-width letters, digits, and `_`; its name can be anything.

**With the input method left on** (DD-065), the keys of the syntax give full-width
characters. The ones that cannot be anything else are read as typed:

| Typed | Read as |
|-------|---------|
| `ーー＞`, `－－＞`, `＜ーー＞`, `ーーー` | `-->`, `-->`, `<-->`, `---` |
| `＝＝＞`, `。。＞` | `==>`, `..>` |
| `ーーはいーー＞`, `＝＝主＝＝＞`, `。。控え。。＞` | `--はい-->`, `==主==>`, `..控え..>` |
| `A：受付` (after a lane's alias) | `A: 受付` |
| `A ＝ 受付`, `legend ーー＞ ＝ …`, `link A: 受付 ＝ …`, `note A: 受付 ＝ …` | `=` |
| `＃ …` | `# …` |
| `｛` at the end of a line, `｝` at its start | `{`, `}` |

An arrow is written between spaces: right after kana, `ーー＞` is read as part of the
name (`サーバーーー＞` could end `サーバー` or `サーバ`). `――` (the Japanese dash) is
text. Brackets of shapes in full width (`（開始）`, `＜確認＞`, `「「サブ」」`) stay text
too, since names are full of them (`検品（全数）`); `suiren check` and the command line
warn where a whole name is wrapped in them, about `->` or `→` before a lane's alias
(`A: x -> A: y`), and about a label between pipes (`-->|yes|`) from other notations. The check also warns about the shapes and
arrows of Mermaid and PlantUML that end up in a name (DD-083): a whole name in braces
(`{Paid?}`; a decision is `<Paid?>`) or square brackets (`[Start]`), a node with its
id (`Check[Check stock]`, `B{In stock?}`, `D((End))`), an arrow that points back
(`<--`), and `--`, `==`, `===`, `..`, `...`, or `-.->` right before a lane's alias and
a colon; it notes an arrow out of a decision without a label. It also notes a decision
with one arrow out (`single-branch`: a decision has an arrow for each answer) and steps
that lead to each other in a circle that no arrow leaves (`closed-loop`: add a decision
that leaves the loop, or an end; DD-085); lines without a head (`---`) count for
neither, and a two-way arrow alone is no loop; a decision whose only lines out have no
head gets `no-way-out`, since such a line is no answer (DD-092). And it warns about
three lines of other notations that are read as something else entirely (DD-084):
`C => S: Order` defines a lane `C` named `> S: Order` (where `C` is a lane already, it
is the error "Duplicate lane alias", which then says that `=>` is no arrow); `S: Ship
<-- W: Pick --> C: Done` and `S: Receive -- W: Pick --> C: Done` are one arrow labeled
`W: Pick` (`looks-like-step`); and `C: (Order) --> S` is a step named `S` in lane C.
A line of another notation that is no syntax here (`lane B: Billing`, `participant Billing`, `flowchart
TD`, `swimlane LR`, a code fence, `C -> S: Order`) is an error that says what to write.

## Node Shapes

The written form of a node name selects its shape. The markers are not part of the name: `S: (Start)` and `S: Start` are the same node.

| Element | Syntax | Example | Rendered as |
|---------|--------|---------|-------------|
| Start | `(Name)` | `HR: (Offer Accepted)` | Pill (rounded ends) |
| End | `((Name))` | `HR: ((Onboarding Done))` | Pill with a double outline |
| Decision | `<Name>` | `S: <In Stock?>` | Diamond |
| Fork / join | `[= Name =]` | `HR: [= Prepare =]` | Thick bar across its own lane and the branch lanes; the name only identifies it |
| Subprocess | `[[ Name ]]` | `MG: [[ Plan Onboarding ]]` | Rectangle with double sides (reference to another diagram) |
| Data store | `[(Name)]` | `HR: [(Employee DB)]` | Cylinder |
| Document | `[/Name/]` | `HR: [/Contract/]` | Rectangle with a wavy bottom |
| Timer | `[@ Name @]` | `ER: [@ Observe 4 h @]` | Box with round corners and a clock: a wait or a deadline |
| Message | `[> Name >]` | `BUS: [> OrderCreated >]` | Box with round corners and an envelope: a message sent or received |

A shape written anywhere applies to the node everywhere, so it is enough to write it once. Writing two different shapes for the same node is an error. A name that only contains such characters inside, such as `Review (optional)`, stays a normal node.

### Parallel Work

Write a fork bar, one edge from it to each parallel branch, and one edge from each branch into a join bar:

```
HR: [= Prepare =] --> IT: Issue PC
HR: [= Prepare =] --> GA: Arrange Desk
IT: Issue PC --> HR: [= Ready =]
GA: Arrange Desk --> HR: [= Ready =]
HR: [= Ready =] --> EM: First Day
```

Branches are placed one row below the fork and the join one row below the branches. Each bar stretches across the lanes of its branches and its own lane, so every branch drops straight down: write a bar in the lane the flow comes from, or goes on in.

## Links Between Diagrams

Split a large process into an overview and detail diagrams, and link them:

```
link FS: [[出張修理]] = field-repair.svg
link RC: ((請求へ)) = billing.svg
link SM: Escalate = https://wiki.example.com/escalation
```

| Element | Syntax | Rendered as |
|---------|--------|-------------|
| Link | `link LANE: Node Name = target` | The node becomes clickable; its label is drawn in the link color, underlined, with the target as a tooltip |

- The target is the last word of the line, so node names may contain `=`. Relative paths (`repair.svg`, `../other/x.svg`), fragments (`#top`), `http(s):` and `mailto:` URLs are accepted; other schemes such as `javascript:` are an error.
- Shape markers may be written or left out (`link FS: 出張修理 = ...` is the same node). A link line may come before or after the node's flow lines; if the node appears nowhere else, the link line declares it.
- A node can have one target; linking it twice to different targets is an error.
- Links work when the SVG is opened directly in a browser, inlined into HTML, or embedded with `<object>`. Where the SVG is shown as an image (`<img>`, including GitHub Markdown), it cannot be clicked: list the related diagrams as text links next to it.

Typical use: subprocess nodes `[[ ... ]]` link to the diagram that details them, the start node of a detail diagram links back to the overview, and end nodes such as `((To billing))` link to the next process. See `examples/service/`.

## In Markdown

Inside a Markdown document, write the diagram as a fenced code block whose info string
is `swimlane`, optionally followed by a name (letters, digits, `-`, `_`) that becomes the
SVG file name. A [`title` line](#a-visible-title) is drawn above the diagram and is
its accessible title and the image's alt text; without one, the first comment line is
the accessible title and alt text (and nothing is drawn), and without that, the
block's name:

````md
```swimlane order-flow
title Order handling
C = Customer
S = Sales
C: (Order) --> S: Ship
```
````

`suiren markdown file.md` renders such blocks to SVG files and keeps image links next to
them; `renderMarkdown()` turns them into inline SVG (DD-032).

## Kinds of Lines

Outside business flows the kind of a connection matters as much as its direction
(DD-048):

| Arrow | With a label | Drawn as | Typical use |
|-------|--------------|----------|-------------|
| `-->` | `--Label-->` | Solid line | Control flow (the default) |
| `..>` | `..Label..>` | Dotted line | Information, messages, signals |
| `==>` | `==Label==>` | Thick line | Main or material flow |
| `---` | `--Label---` | Solid line without a head | A record or an association |
| `<-->`, `<..>`, `<==>` | `<--Label-->`, ... | Heads at both ends | Request and reply, exchange |

```
OP: (Release) ==> CL: Build image ==> DV: Flash
CL: Build image <..sync..> DV: Report status
DV: Flash --- CL: [(Audit log)]
legend ==> = Software delivery
legend ..> = Messages
```

- Only arrows of the same kind share a line: a dotted arrow never merges into a solid
  trunk, so its kind stays visible.
- A plain arrow (`-->`) back to an earlier step is drawn dashed (DD-014). A loop written
  with another kind keeps its look.
- Where lines cross, the less important one is interrupted: dotted before solid before
  thick; between equals, the one across the flow. A dot marks where one arrow's line
  joins or leaves another one's.
- Layout treats every kind the same way: two-way and headless lines still run from the
  first step to the second.
- A label wider than about 120 px is written on two lines where its arrow runs as its text
  does, so that it takes less of the line; it breaks where names break, and a single word
  stays whole. It keeps one line where only that has a clear place near the start of its
  arrow, and every label of a diagram keeps one line where the second lines would cost one
  of them its clear place (DD-156).
- A data store or document that one step of its lane writes to with `---` or `..>`, and
  that nothing else touches, sits beside that step on its row. The step stays in line
  with the other steps of its lane; the record stands on its right, or on its left when
  the step hands over to a step on its row further right (DD-074).
- A step whose arrows of one kind go to three or more other lanes (a broadcast) sends them
  out through one trunk, with a dot where each leaves it.

**Legend**: `legend ARROW = Meaning` lines (any of the arrows above, without a label) draw
a key under the diagram, so the kinds keep their meaning in a standalone image.

## Lists

Many steps with the same step before them and the same step after them, such as the
parts of a kit, are written once each between braces (DD-047):

```
MC: Shop order --> {
  DR1-001 Output shaft ×1     # lane MC, like the node before the list
  DR1-002 Bearing housing ×1
  WH: DR1-014 Bolt M4×12 ×4   # another lane
  DR1-015 Bolt M4×16 ×8       # lane WH, like the member above
} --> C1: [= DR1 kit complete =]
```

means the same as one line per member:

```
MC: Shop order --> MC: DR1-001 Output shaft ×1 --> C1: [= DR1 kit complete =]
MC: Shop order --> MC: DR1-002 Bearing housing ×1 --> C1: [= DR1 kit complete =]
...
```

- `{` ends the line that opens the list; `}` starts the line that closes it. One member
  per line, so a column copied from a parts list becomes the members. No commas: a comma
  at the end of a member is part of its name, and `{ A: X, A: Y }` on one line is one
  step; the check warns about both (DD-116).
- Either side may be left out: `NODE --> {` … `}` (fan-out), `{` … `} --> NODE` (fan-in).
- A label on the arrow into or out of the list applies to every member:
  `S: <Approve?> --yes--> {`.
- A member may be a short chain (`WH: Bolt --> Wash`): the first node gets the arrow in,
  the last node the arrow out.
- A member without `ALIAS:` is in the lane of the member above it; the first member, in
  the lane of the node before the list. After `}` the next node names its lane.
- Every line between the braces is a member, so a member does not go on with the next
  line after an arrow at its end (DD-128): that is an error.
- Lists do not nest, and only steps go between the braces (no lane definitions or links;
  a line that begins with `phase` is a step there, as it was before phases existed).

## Long Statements

A line that ends with an arrow goes on with the next line (DD-128), exactly as if both
were written on one:

```
S: Receive order -->
  W: Check stock --yes-->
  W: Ship
```

- Any arrow does, with or without a label, also before spaces or a comment. The
  indentation is free, but indent the line: the check warns about one that begins in the
  first column (`unindented-line`), since it reads like a statement of its own below one
  that was cut after its arrow. (In full width, `ーーー` at the very end of a line stays part of
  the name; write `---`.)
- The next line begins with the step the arrow leads to, or with the `{` of a
  [list](#lists); `} -->` goes on as well. A step without `ALIAS:` is in the lane of the
  step before the arrow.
- Only lines that are a comment may stand between. A blank line, the end of the text, or
  a line of another kind (a lane, `phase`, `note`, …) is an error at the arrow. A step
  whose name reads like such a line is written with its lane: `S: phase out`.
- A line that begins with an arrow is an error: put the arrow at the end of the line above.

## Same Lane

A node written without `ALIAS:` is in the lane of the node written just before it, in the
same statement or list (DD-047): `S: Receive --> <Check> --> W: Ship` puts `<Check>` in lane S.
The first node of a statement always names its lane. A name that starts like `Word:` is still
read as a lane reference, so `S: Receive --> Note: check` is an error unless `Note` is a
lane; names such as `Step 1: check` or `手順: 確認` stay names. A lane's alias and a colon
with nothing behind them (`S: Receive --> W:`) lack the step's name and are an error.

## Phases

A flow that goes through stages (the days of a close; drafting, review, and decision of
an approval) is divided by `phase` lines (DD-075):

```
A = Applicant
M = Manager
F = Finance

phase Request
A: (Need) --> A: Fill in the form

phase Approval
A: Fill in the form --> M: <Approve?>
M: <Approve?> --no--> A: Fill in the form
M: <Approve?> --yes--> F: <In budget?>

phase Payment
F: <In budget?> --yes--> F: Pay --> A: ((Received))
F: <In budget?> --no--> A: ((Declined))
```

- `phase Name` begins a phase; everything after the word is its name. A phase is drawn
  as a band across all lanes with its name at the left (above, with horizontal lanes),
  and the phases follow each other in the order in which their names first appear.
- **A step belongs to the phase under which it is first written.** So the arrow that
  enters a phase is written under that phase: `A: Fill in the form --> M: <Approve?>`
  stands under `phase Approval`, where `Approve?` belongs.
- **A step written alone on a line belongs to the phase above that line**, wherever
  else it is written. This places a step that several phases lead to: when the manager
  can decline too, `A: ((Declined))` on a line of its own under `phase Payment` keeps
  the end in the last phase. Alone under two phases is an error.
- The steps of a phase stand below all steps of the phases before it (to the right of
  them with horizontal lanes). An arrow to a step of an earlier phase leads back and is
  drawn dashed like any loop, whatever the order of the lines.
- A name written again goes on with that phase. Steps written above the first `phase`
  line belong to no phase and come first.
- A phase without steps is not drawn. `suiren check` warns about it, and about phases
  whose names look the same and are not (`Day 1` and `Day １`).
- Before `=` or `:` the word is a lane's alias like any other (`phase = Phase`,
  `phase: Step`), and a line inside a [list](#lists) is a member, also one that begins
  with the word.
- Equivalent steps are packed into a grid, and a record stands beside its step, only
  within one phase.

## Groups of Lanes

Lanes that belong together (the departments of one company, the services of one
system, the suppliers) are put into a group by a `group` line (DD-076):

```
C = Customer
S = Sales
W = Warehouse
A = Accounting
T = Carrier
group S, W, A = Our company

C: (Order) --> S: Take the order --> W: Pick --> T: Deliver --> C: ((Received))
W: Pick --> A: Invoice
```

- `group ALIAS, ALIAS = Name` names the lanes of the group, by their aliases, and then
  the group. The name stands above the names of its lanes, on a rule as long as the
  group (at the left of them with horizontal lanes), and the line between two lanes is
  solid where a group begins or ends.
- The lanes are defined above the line, and **stand next to each other**: the order of
  the lanes is the order of their definitions, and a group does not change it.
  `group C, W = X` above is an error that names the lane in between (`S`).
- A lane is in one group at most, and a group may have one lane. Lanes without a group
  stand between the groups as they are. Every `group` line is a group of its own, also
  when two have the same name (the outside parties at both ends of a diagram).
- The commas and the equals sign may be typed in full width (`，` `、` `＝`).
- A long name wraps as wide as the names of its lanes together, and the lanes become
  wider when its widest line needs more room. Beside horizontal lanes a name wraps like
  the name of one lane, and the rows of the group become higher when its lines need it.
- With `laneOrder: "auto"` (the suggested order of the lanes) a group stays in one
  piece.
- Before `=` or `:` the word is a lane's alias like any other (`group = Group`,
  `group: Step`), and a line inside a [list](#lists) is a member, also one that begins
  with the word.

## Steps Across Lanes

A step that several actors do together (a joint review, a meeting, a system that two
departments share) is written with the aliases of all its lanes, joined by `+`, every
time it is named (DD-124). It says who does one step; work done in turn is two steps and
an arrow, and different work at the same time, each lane its own, is a fork bar and a
join bar ([Parallel Work](#parallel-work)):

```
C = Customer
S = Sales
L = Legal
F = Finance

C: (Ask) --> S: Draft --> C+S+L: Joint review --> F: Book invoice
C+S+L: Joint review --> L: Finish contract
```

- `S+L+C: Name` is one step whose box reaches over the lanes `S`, `L` and `C`: from half
  a step before the line of the first of them to half a step beyond the line of the
  last (in the order of the lanes, whatever the order written). Its home is the lane
  written first; its id is `S:Name`.
- It is written with all its lanes **every time** it is named: in an arrow, a list, a
  `note`, a `mark` and a `link`. The order of the lanes
  does not matter: `S+L+C: Name` and `L+S+C: Name` are the same step, before or after
  each other.
- The same name with only some of its lanes (`C: Name`, or `S+L: Name`) is an error that
  names both lines: write all its lanes there too, or give one of the two steps another
  name. The part before the colon says where a step is, so `C: Name` is never this step,
  and it does not become a second box of the same name in `C` when the step loses a
  lane. A step of the same name in a lane that it does not cover is another step.
- `+` may be typed in full width (`＋`), with spaces around it. Every part must be the
  alias of a defined lane; otherwise the text stays what it was before (a name), so no
  diagram written before changes its meaning.
- The lanes **need not stand next to each other**: `A+C: Name` with `B` between them is
  one step of `A` and `C`; `B` is a lane in between, not a lane of the step. It is drawn
  on one row as a whole box over every run of its own lanes, each with the name, tied
  by two thin lines over the lanes in between (under the arrows, with a gap where one
  crosses). No step of a lane in between stands on that row; an arrow of a lane in
  between may cross the tie straight, and meets the step at its nearest box (of two as
  near, the earlier one). A lane written twice is an error.

  ```
  S = Sales
  L = Legal
  F = Finance

  L: Draft --> S+F: Agree on terms --> L: Review
  L: Draft --> L: Review
  ```

- A plain step, a subprocess `[[ ]]`, a data store `[( )]` and a document `[/ /]` may
  lie across lanes. A decision, a start or an end, a fork/join bar, a timer and a
  message may not: an error names the step and its shape, also when the shape comes
  from another line that names it.
- Written across two different sets of lanes that overlap (`A+B: X` and `B+C: X`) is the
  same error as a part of its lanes: it names both lines.
- The step takes a row of its own in every lane it covers: no other step, and no grid
  of equivalent [list members](#lists), stands beside it on that row. An arrow between
  it and a step of one of its lanes meets it over that lane; an arrow to a step beside
  it meets it over the lane at the end that faces that step. An arrow never meets the
  tie.
- It may cross the border of a group, be a branch of parallel work, and carry a note, a
  mark, a link and a number like any step. Its name wraps at the width of its box, and a
  word wider than the box, such as a file name, is broken in it, since the box does not
  grow with its name (DD-155). With
  horizontal lanes it reaches down over its lanes and its name wraps as a step's. The texts for screen readers name all its lanes, and a lane it covers is
  not empty for `suiren check`.
- In the SVG its group has the class `suiren-span` and `data-lanes` with its lanes
  (`data-lanes="S L C"`); with lanes in between, the group holds its boxes, and the tie
  is drawn under the arrows (`suiren-span-under`, `suiren-span-tie`). A mark draws every
  outline bold; a note stands in every box; each box has the sign of a link and the
  badge of a difference.

## Notes on Steps

A note says what a reader needs at a step and what does not belong in its name: a
deadline, the system or form used, what to bring to a counter, the amount that decides
who signs (DD-078).

```
note S: Receive order = Within 3 business days
note 窓口: 転入届 = 本人確認書類、マイナンバーカード
```

- `note LANE: Node Name = Text`. The step is written as on a `link` line: the shape
  markers may be written or left out, the line declares the step if it is written
  nowhere else (and belongs to its phase as a `link` line does), and renaming the step in
  the editor changes it here too.
- **Where the text begins**: at the first equals sign that stands between spaces (half
  or full width); without one, at the first equals sign. So a name may hold `=` inside a
  word (`note S: Set x=1 = see the manual`), and Japanese typed without spaces works
  (`note A: 受付＝3営業日以内`). A name with ` = ` in it cannot take a note. The text
  may hold anything, arrows included; ` # ` starts a comment as on every line.
- Several `note` lines for one step are its paragraphs, in the order written; the same
  text written twice for one step is kept once.
- Drawn inside the step, under its name: a hairline as wide as the text, then the
  paragraphs in the size of arrow labels, each wrapped about as wide as names. The step
  grows as needed, in every shape. A decision grows most, since a diamond holds text
  only around its middle: where room matters, write the note at the step before or
  after it.
- A fork/join bar shows no text, so a note for one is an error, as are a note line
  without an equals sign or without text after it. A line with an arrow before the
  equals sign is a flow line (and an error, since `note S` is no step).
- Before `=` or `:` the word is a lane's alias like any other (`note = Notes`,
  `note: Step`), and a line inside a [list](#lists) is a member, also one that begins
  with the word.

## Step Numbers

Written procedures are cited by number ("see step 7"). The word `numbered` on the first
line (`swimlane numbered`, or the option `numbered: true`, or `--numbered`) numbers the
steps (DD-079):

- Every step of the work (a rectangle, decision, subprocess, timer, or message) gets a
  number, counted from 1 in the order in which the steps are **first written** in the
  source. Starts, ends, fork/join bars, data stores, and documents get none: they are no
  steps of the work.
- The order is the source's, not the drawing's: the numbers follow each path as the
  author wrote it (the main flow, then the exceptions), and they are the same in every
  mode, orientation, and width. To change them, change the order of the lines.
- Drawn as `N.` in bold before the first line of the name; the name wraps in the width
  left beside the number, so the number never stands alone on a line.
- The number is not part of the name: references, links, renaming, and `suiren check`
  are as before. The description for screen readers and the tags of connectors in the
  screen mode name a step with its number.

## Ids of Steps

A step is found by its lane and its name, so a new name makes it a new step. A line `ids`
gives the steps of a text numbers that stay (DD-130). It is an offer, not the usual way to
write: names stay that, and a text without the line means what it always meant.

```
swimlane
S = Sales
W = Warehouse
ids 3

S@1: Receive --> S@2: <In stock?>
@2 --Yes--> W@3: Ship
@2 --No--> S: Decline
note @3 = Before noon
```

- **`ids`**, alone on a line after the first line and before the first step, once. The
  number behind it (`ids 3`) is the highest id ever given, so that the id of a step that
  was deleted is not given again; it may be left out. The check notes a number that is lower
  than an id in the text (`low-ids-line`).
- **`LANE@5: Name`** is the id and the name; `S+W@5: Name` for a step across lanes, shapes as
  always (`S@2: <In stock?>`). **`@5: Name`** takes the lane over from the step before it, as
  a bare name does. **`@5`** alone is the step, wherever a step may stand: in statements and
  lists, and after `note`, `mark`, and `link`. A name without a lane after `@5` is in the lane
  of `@5`.
- `@5` stands for the lane, the shape, and the name of the first place in the file that
  writes the id with a name. That place may come later in the file.
- **An id is a number** of 1 to 6 digits without a leading zero, with no space around the
  `@` (`＠` is read as `@`). A word is an error: it would go stale with the name.
- An id is never drawn: the drawing is the same, byte for byte, as without ids. It is not
  the number that [`swimlane numbered`](#step-numbers) draws.
- A step may do without an id (`Decline` above; the check notes it, `missing-id`). `S: Receive`
  is the same step as `S@1: Receive`.
- The command `suiren ids` writes the numbers and takes them away again
  ([GUIDE.md](GUIDE.md#ids-of-steps)). A person may write them too: the next number is one
  more than the highest on the `ids` line and in the text.
- An id belongs to one text. The same number in two files means nothing.

What is refused:

| Written | Why |
|---|---|
| `@99`, and no place gives it a name | The message says which ids there are |
| `S@5: Receive` and `S@5: Take`, or `W@5: Receive` | One id, two steps: a rename not finished, or a number given twice. The message names both lines |
| `S@5: Receive` and `S@9: Receive` | One step, two ids |
| `S: @5` | It reads like the step with the id 5: write `@5` alone. A name that begins with `@` needs an id before the colon, `S@7: @5` |
| `S@5` without a name | Write `@5`, or the name too |
| `S@pay: Pay`, `@pay`, `@05`, `S @5: Pay` | Not an id |
| `@5` or `S@5: Receive` at the start of a line, without an `ids` line above | The message names the missing line. In the middle of a line, or on the line that goes on after an arrow, it is a name, as it was before there were ids |
| `ids` twice, or below a step | |

**What is not caught**: a wrong number that another step has. `@12` for `@21` is a valid text
with another arrow. Where that matters, write the name with the id (`S@21: Invoice`), which is
checked.

## Emphasis

`mark LANE: Node Name` draws a step with an outline two and a half times as thick and
its name in bold (DD-080): the steps that changed in this revision, the bottleneck, the
step under discussion. It needs no color, so it survives print, the dark theme, and
forced colors.

```
mark W: Pick items
```

- One step per line, written as on a `link` line (shape markers optional; the line
  declares the step if it is written nowhere else). Marking a step twice is no error;
  marking a fork/join bar is.
- Emphasis is temporary by nature, so it lives on lines of its own: adding and removing
  it is a diff of whole lines and leaves the flow lines alone.
- What the emphasis means is said in words: in a note, a comment, or the text around the
  picture. The inner lines of shapes (the ring of an end, the sides of a subprocess, the
  cap of a cylinder, the icons) keep their width.
- Before `:` or `=` the word is a lane's alias (`mark = Marketing`), and in a list the
  line is a member.

## A Visible Title

A picture that leaves its page (a PNG in a slide, a PDF, an image on GitHub) should
say what it shows. A `title` line draws a title above the diagram (DD-081):

```
title Order processing
title 受注から出荷まで
```

- `title Text` on a line of its own, anywhere outside a list (usually at the top);
  everything after the word is the title. ` # ` starts a comment as on every line.
- A diagram has one title: a second `title` line is an error that names the line of
  the first, and so is a `title` line without text.
- Drawn in bold, a third larger than the names of steps, at the top left of the
  drawing, above the names of the lanes and of their groups (with horizontal lanes
  above the band of the phase names too). It wraps to the width of the drawing
  (Japanese between phrases, as names do); a word wider than the drawing makes the
  drawing wider to the right. Nothing else moves: the title has a band of its own.
- The title is the diagram's accessible name (the SVG's `<title>`): it takes the place
  of the file name that the command line gives, the first comment line in Markdown,
  and the option `title`, which name only a diagram without a `title` line. A screen
  reader hears it once.
- In a scroll box (`renderScrollable`, Markdown rendered inline) the title scrolls
  away with the diagram, and the lane names stay in view.
- Before `=` or `:` the word is a lane's alias like any other (`title = Titles`,
  `title: Step`), and a line inside a [list](#lists) is a member, also one that begins
  with the word.

## Large Diagrams

- Write the parts of a kit as a [list](#lists) instead of one line each: the
  1000-part sample is half as long that way.
- Run `suiren check file.swim` (or `.md`). The same name written twice is the same node,
  so a misspelled name quietly becomes a new step that nobody finds among 1000. The
  check warns about names in one lane that differ only in character width, spaces, or
  case ("部品 揃い" beside "部品揃い") or in characters that look the same (an
  invisible character, another dash, `入カ` with a katakana for `入力`; DD-068), lanes
  without steps, and names that hold what was meant as syntax (`受付 -> B: 出荷`,
  `（開始）`, `{OK?}`, `S: Ship <-- W: Pick`; DD-065, DD-083), and lines of other
  notations read as something else: `C => S: Order` (a lane), an arrow labeled
  `W: Pick` (a label like a step), `--> S` (a step named like a lane; DD-084). It notes names that look
  like one name spelled two ways (`サーバー` and `サーバ`, `受け付け` and `受付`),
  arrows out of a decision without a label, and steps that nothing leads to or that
  lead nowhere, which catches other typos ("加工支持" for "加工指示"). `checkDiagram(source)` does the same in code, and rendering with the
  command line prints the warnings. `checkFixes(source, finding)` gives the ways to
  resolve a finding as edits of the source (the other spelling, `-->`, half-width
  brackets, a start or an end; DD-070), which the VS Code extension offers as quick
  fixes and `suiren check --json` prints with each finding, placed in the file (DD-086).
- Diagrams with hundreds of steps are best generated from their data by a short script,
  as `examples/manufacturing/machine.mjs` does, or split into an overview and
  linked detail diagrams.

## Intentionally Excluded

| Feature | Reason |
|---------|--------|
| Jump / GOTO | Encourages poor process design; use subprocess decomposition instead |
| Config file import | Violates "single file, self-contained" principle |
| Indent-based structure | Complicates parser, produces unclear diffs |
