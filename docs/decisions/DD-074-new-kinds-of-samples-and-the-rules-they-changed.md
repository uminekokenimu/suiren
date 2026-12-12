# DD-074: New Kinds of Samples, and the Rules They Changed

**Status**: Current. Follows DD-058. Changes the order of routing (shortest
first), the cost of crossings, where a record stands beside its step (DD-048), and the
search window of an arrow that joins others (DD-039).

**Problem**: Every new kind of sample so far showed a rule worth changing. Four kinds
were missing: an approval circulated through many ranks, with returns (稟議); a
month-end close by working day; a public procedure in which a citizen goes from
counter to counter; a review after an incident. Drawn for the first time, they showed
five things, and the samples that existed had all of them too:

1. **A handoff on one row bent although a straight line was free.** Arrows were routed
   shortest first, and a shorter arrow had taken one of the two sides that face each
   other: the arrow from the row above entered the side, or the step sent on from it.
   The handoff then left by the bottom and came round (three bends). 18 such arrows in
   the 33 samples, four of them in the OAuth sample that the README shows.
2. **Two arrows of one step crossed each other**: both branches of a decision right
   below it, or the way back into a step and the way out of it. A crossing cost 25 px
   of length, whatever was crossed. 34 such crossings in the samples, 1,363 in 300
   random diagrams.
3. **A step with a record beside it stood beside its lane's line.** The two were
   centered as a pair, so the step was 60 to 110 px off the line of the steps above and
   below it, and the flow through it bent twice; so in the cookbook's own picture of
   the pattern. Ledgers (台帳) are in every office procedure.
4. **The record stood where the handoff leaves**, and the arrow climbed over it.
5. **Arrows into one step climbed to join the first of them where it starts.** An
   arrow that joins others searches near its own end and the nearest point of their
   tree (DD-039). With four lanes handing over to one step far to the right, that
   nearest point was the start of the first arrow, one row up.

**Decision**:
1. **Straight lines first.** An arrow whose two steps stand on one row, or one below
   the other, with no step between them, is routed before all others (`straightLine`,
   `routingOrder`). Nothing serves it better than the two sides that face each other,
   and an arrow from another row can bend into another side. Not an arrow back against
   the flow (it gives way to the arrow it answers), not the arrows of bars and of
   packed parts, whose ports are elsewhere. Among them, and among the rest, shortest
   first as before.
2. **Crossing an arrow of one's own steps costs 250** instead of 25
   (`KIN_CROSSING_COST`): an arrow that leaves or enters one of the two steps of the
   arrow being routed, or the line that such arrows share (a trunk stands for the step
   its arrows have in common). Two branches then leave one side of a decision next to
   each other, one inside the other, or one takes another side.
3. **Crossing right before an arrowhead costs 600** (`HEAD_CROSSING_COST`; it cost 300,
   like crossing where an arrow leaves its step or where its label goes). Without it
   the second rule traded crossings of kin for crossings at heads, 60 instead of 42.
4. **A step with a record stays on its lane's line; the record stands on its side.**
   A lane is as wide as its content reaches to the left and to the right of its line
   (`laneExtents`), so the line of a lane with records is not in its middle, and the
   lane is about as wide as before. The record stands on the right, or on the left when
   the step has an arrow with a step of its own row further right and none further left
   (`withRecordSides`).
5. **An arrow that climbs to join others looks further.** When a forward arrow's route
   to the arrows into its step goes against the flow, the search is repeated in the
   four times wider window, and the cheaper route is taken; up to eight arrows into one
   step (`CLIMB_RETRY_MAX`). The parts of a kit, hundreds into one bar, keep the near
   window alone: with the wider one the 1000-part sample took 7.2 million steps instead
   of 5.0.
6. **What was seen is measured.** `tools/readability.mjs` counts arrows that bend where
   a straight line was free, crossings of arrows that share a step, crossings within
   16 px of an arrowhead, arrows that go against the flow, and labels at twin exits
   (two arrows that leave a step next to each other, each label on the outer side of
   its line: beside the line, and still unmistakable). The samples have budgets for
   all of them.
7. **The four samples** are in `examples/business/`: `ringi`, `month-end-close`,
   `moving-in`, `incident-review`.

**Numbers** (300 random diagrams over the whole language, default options):

| | Before | After |
|---|---|---|
| Crossings | 6,623 | 5,822 |
| Crossings of arrows that share a step | 1,363 | 438 |
| Arrows that bend where a straight line was free | 281 | 34 |
| Arrows that go against the flow | 496 | 348 |
| Bends | 12,745 | 12,237 |
| Length of all lines | 4.03 million px | 4.05 million px |
| Pairs of arrows that cross twice | 315 | 266 |
| Crossings at an arrowhead | 42 | 45 |
| Close runs in opposite directions | 265 | 306 |
| Labels beside their line (at twin exits) | 231 (123) | 233 (143) |
| Passes, steps of the search | 405, 11.7 million | 408, 12.4 million |

In the samples of before: no handoff bends any more (18 did), 11 crossings of arrows
that share a step are left of 34, and 5 close runs in opposite directions stand
against 2. The 1000-part sample takes 5,045,117 steps (5,066,060 before).

**Alternatives considered**:
- Keeping a labeled arrow's first run free of crossings only as far as its label
  reaches (it is kept free as a whole, which sent one arrow around it in a zigzag) →
  7% more crossings in the random diagrams: the long runs that stayed free had kept
  other arrows from cutting through
- A cost of 150 or 400 for crossing kin → the crossings fall with the cost (6,070 at
  80, 5,920 at 150, 5,782 at 250, 5,682 at 400), bends and length rise; above 300 it
  would cost more than crossing where an arrow leaves its step, which is worse
- The higher cost also where an arrow leaves its step → many branches cross a line
  right below their decision and have no other way; the approval through many ranks
  needed a second pass and grew by 250 px
- Keeping 32 px before every head free → arrows stepped aside to cross a track further
  (13 bumps in 300 diagrams instead of 5) and crossings at heads did not fall
- A cost for stepping aside right before a head → 89 of 300 diagrams changed and no
  measure moved
- The record on the left whenever the step hands over to the right → with a handoff
  from the left as well, one of the two has to go around the record either way; the
  right stays the place a reader expects
- A symmetric lane, wide enough for the record on both sides of its middle → 180 px
  more for a lane with one ledger, half of it empty
- The wider search for every arrow that climbs → four times the work on the samples
  with packed parts, and the same drawings elsewhere
- Routing again, in another order, the pairs that still cross twice → a pass of its
  own with its own cost; left for later (TODO 1)

**Rationale**: A handoff along a row is the sentence a swimlane diagram is made of; it
must be a straight line whenever it can be. An arrow that crosses another one of its
own step makes a reader check twice which branch is which, and nearly always one of
the two can take another side. A record belongs to its step and not to the flow, so it
must not move the step out of the flow. None of the rules is a special case of one
sample: each showed in the old samples as soon as it was counted.

**What the new samples miss** (for the swimlane features of DD-058, finding 9): phases most of all (the working days of
the close, drafting, circulation, decision, and execution of the approval, the old
address and the new one); then lane groups (the ranks of one department against the
departments that are consulted; the offices of one town hall); a note on a step (what
to bring to a counter, the amounts that decide who signs); numbers for the steps of a
procedure that people cite by number.

**Left open**: a line that steps aside and back around another arrow's head (the way
back in `moving-in`; 193 steps aside in 300 diagrams, 220 before); pairs that cross
twice (266); labels of returns that join one line right below their decisions (six of
sixteen labels beside their line in `ringi`). See TODO 1. Pairs that cross twice and
close runs in opposite directions are mended by a second search of the stretch where
they are made (DD-095).

**Verification**: 25 changes made on purpose to the new rules are each noticed by a
test (the budgets, seeded diagrams in which a rule makes the difference, small
diagrams of each pattern, the samples themselves, and the work of the 1000-part
sample). Four parts of a first version were removed because nothing could tell them
from their absence.
