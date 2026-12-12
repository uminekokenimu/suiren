# DD-075: Phases, Bands Across All Lanes

**Status**: Current. Follows DD-058 (finding 9): the first of the swimlane
features, and the one that the samples of DD-074 missed most.

**Problem**: A swimlane diagram says who does a step; it could not say when. People
speak of a process in stages: the working days of a month-end close, drafting,
circulation, and decision of an approval, the old town and the new one of a move. The
samples of DD-074 drew the days of the close as five timers and left the rest to the
reader. Every tool for swimlane diagrams has phases (Visio calls them phases or
separators), as bands across all lanes.

**Decision**:
1. **A line `phase Name` begins a phase.** Everything after the word is the name. The
   phases follow each other in the order in which their names first appear, and a name
   written again goes on with that phase.
2. **A step belongs to the phase under which it is first written**, like a node is the
   node of its first shape. So the arrow that enters a phase is written under that
   phase. A step above the first `phase` line belongs to none, and stands first.
3. **A step written alone on a line belongs to the phase above that line**, wherever
   it is written first. An end that several phases lead to (a rejection that every
   approver can pronounce) is first written under the first of them; alone on a line
   under the last phase it is where a reader looks for it. Alone under two phases is
   an error.
4. **The steps of a phase stand below all steps of the phases before it** (to the
   right of them with horizontal lanes). The rows are given stage by stage
   (`phaseStages`, `assignRanks`): a step of a later phase that is ready waits until
   every step of the earlier ones has its row. An arrow from a later phase to an
   earlier one leads back by definition: it is taken out before the search for loops
   (`findBackEdges`) and drawn dashed like any way back.
5. **A phase is a band across all lanes** (`LayoutResult.phases`: `start` and `size`
   along the flow). Between the last row of a phase and the first row of the next
   there are 24 px more, with a line across everything in their middle; the routing
   tracks of that corridor stand on both sides of the line, a track away from it, as
   they do at the line between two lanes.
6. **The names stand in a band of their own**, beyond the first lane: a column at the
   left for vertical lanes, a strip at the top for horizontal ones
   (`phaseHeaderSize`; `offsetX` or `offsetY` reaches that far). They are written
   horizontally, at the beginning of their band, beside a thick rule as long as the
   band: the look that lane names have in the other orientation, since phases are to
   the flow what lanes are across it. A name wraps at two thirds of the width of node
   text (a column that every row pays for), and a band is at least as long as its
   name needs.
7. **Within one phase only**: equivalent steps are packed into one grid, a record
   stands beside its step, and a kit waits right above the step it is for (DD-033,
   DD-048, DD-042). Each of them puts steps into the same rows.
8. **A phase without steps is not drawn.** `suiren check` warns about it
   (`empty-phase`), and says when steps are written below its line that belong
   elsewhere; it also warns about phases whose names look the same and are two
   (`similar-phases`: `Day 1` and `Day １`), since a name written again is what goes on
   with a phase. `checkFixes()` removes the one and gives the others one spelling.
9. **Elsewhere**: the generated description names the phases, and an interactive
   diagram tells each step's phase to a screen reader (English and Japanese); the
   automatic theme has rules for the new elements; VS Code highlights the line, and
   completion offers the word and, after it, the phases that exist.
10. **What stays as it was**: before `=` or `:` the word is a lane's alias
    (`phase = Phase`, `phase: Step`), and a line inside a list is a member, also one
    that begins with the word. A diagram without `phase` lines is parsed, laid out,
    and drawn byte for byte as before.

**Found on the way**:
- **A first step with a record beside it broke the layout** (`A: Receive --- A:
  [(Ledger)]` where nothing leads to `Receive`): an internal error, "could not rank
  nodes", since DD-048. The record got its row together with its step and was never
  visited. No generated diagram had such a record: the chain of the random diagrams
  touches every step but its ends twice. `richDiagram(seed, { records: true })` now
  gives a few steps a record, the first step among them.
- **Dashed arrows that join read as a solid line.** With phases, several returns into
  one step are the usual case (every approver can send the request back). Each line
  counted its dashes from its own start, so on the shared stretch the dashes of one
  filled the gaps of the others. Dashed and dotted arrows that join others of their
  look on the way into their step are now drawn from the head back to the start
  (`dashedFromHead`), with the head as the marker at the path's start. Four older
  samples had such joints and changed with it.

**Numbers**: 3,200 layouts of 400 random diagrams with phase lines between their
lines, under seven sets of options and with hostile names: no step outside its band,
no arrow along a line between two bands, nothing in the band of the names, and no
other invariant broken. The three samples with phases: the approval is 2472 by 1362
px (2140 by 950 without phases: four bands, and a second pass for a label), the close
2665 by 1602 (2571 by 1982 with its five timers), the move 2507 by 1718 (2147 by
1258). In the approval eight labels fewer stand beside their lines, and four pairs of
arrows of one step cross where none did: each approver sends a return up and a
rejection down; the rejections join the line of the first of them, which lies above
the later approvers, and their returns then cross their own siblings (TODO 1).

**Alternatives considered**:
- The names turned by 90 degrees in a narrow column, as Visio draws them → Japanese
  text lies on its side; upright vertical writing needs `writing-mode`, which the
  programs that draw SVG files support unevenly, and letters stacked by hand put the
  long vowel mark and the brackets the wrong way round. The column of horizontal text
  costs 60 to 140 px of width
- A strip across all lanes with the name inside it, and no column → arrows cross the
  strip, so each name would need a free spot of its own, at another place in every
  band
- Listing the steps of a phase (`phase Plan = A: Draft, B: Review`) → every step
  written twice, and one more place to keep in step
- Only the first mention, without the line of its own → an end that several phases
  lead to stays in the first of them, the arrows from the later ones lead back up to
  it and are drawn as returns; the way out was to move every arrow into it under the
  last phase, which takes the lines of an approver apart
- The phase of the arrow's target for every mention → a return to a step that is
  first written there (a rework step) would pull that step into the later phase, and
  the same step would change its phase with the order of two lines
- A `phase` line inside a list → lists are older than phases, and a part may be
  called "phase shifter"
- An error for a phase without steps → a lane without steps is drawn and warned
  about; a phase without steps has no rows to be drawn in, so only the warning is left
- The line between two phases in the corridor as it is, without more room → the
  middle track of the corridor, the first one taken, lies on the line
- Counting dashes from the head with `stroke-dashoffset` → the pattern begins again
  after every gap that a crossing leaves in the line, and the offset would need the
  length of each path with its rounded bends

**Rationale**: A phase is the same thing along the flow that a lane is across it, so
it is written like a lane (one line with a name), drawn like a lane of the other
orientation, and kept by the layout like a lane: a step never leaves it. The rule for
where a step belongs is the one the language has for everything else (written first
decides), with one line to overrule it where it gives the wrong answer.

**Verification**: 102 changes made on purpose to the parser, the rows, the bands, the
drawing, the check, and the editor's help are each noticed by a test. Six parts of a
first version were removed because nothing could tell them from their absence, and
reading the rows again found a fault of its own: a grid whose members waited for
their phase got its rows once for each member. The count of the steps visited is now
held to the number of steps exactly. The visual check measures every phase name in
Chromium against its place beside its band (its self-test moves one out and widens
one), and the heavy tier lays out 80 random diagrams with phases and records under
three sets of options each.
