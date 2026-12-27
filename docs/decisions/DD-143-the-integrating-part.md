# DD-143: The Integrating Part

**Status**: Current. It is about the integrating part of [DD-138](DD-138-the-parts-and-who-may-use-whom.md), which
runs the others, such as labelling ([DD-142](DD-142-labelling-as-one-part.md)). Points 5 and 7 are amended by
[DD-147](DD-147-measured-and-checked-beside-the-product.md): the full evaluation is no part of
the tool, and is handed in where an order needs it.

**Question**: The layout checked options and limits, filled in the mode, ran the parts, and decided how
often, all in one file. What runs the parts has to be one thing that can be read and tried by itself: which
round is tried when, with what asked of it, and which drawing is kept.

**Decision**:
1. **One file runs the parts**: `integrate(task)` in `src/integrating.ts`. A task is the content with its lanes in
   their order, the settings with the defaults of the mode, for overview mode document mode's settings beside
   them, and the work allowed. It gives the finished diagram and the routing that it took.
2. **What it decides**:

   | Decision | Rule |
   |---|---|
   | another round with more room (hint `room`) | while arrows are in conflict or a label has no place: up to 6 rounds, 7 while there are conflicts (DD-029, DD-113). For a label alone only while the routing has taken less than 2,000,000 steps (DD-066) |
   | a narrower one (hint `narrow`) | while the drawing is wider than asked: names wrapped at 1, 0.8, 0.65, and 0.5 of the usual width; a share that places everything as before is passed over (DD-035, DD-140) |
   | a drawing under the other settings | in overview mode, where it could come out smaller (DD-126) |
   | the end | when the work allowed is used up, the best drawing so far is the one; with none yet it is an error (DD-073) |

3. **What it never does**: compute a place, a line, or a size. It hands on what one part gives to the next, reads
   numbers, and chooses.
4. **`layout.ts` is the entrance**: it checks the options and the limits, fills in what the mode sets, orders the
   lanes, and hands over. In the table of parts it is a part of its own, with the order of the lanes. Nothing
   else uses the integrating part.
5. **Two drawings are compared by the evaluation** ([DD-137](DD-137-the-measures-of-a-drawing.md)). Every round is
   measured as far as the orders read, and `better` decides in a named order (`ORDERS` in `src/integrating.ts`). Each order holds one sum, by which
   the layout chose before it had measures; where two drawings are the same in it, the one that was there first stays:

   | Order | Sum | Chooses |
   |---|---|---|
   | `room` | `reportedFaults`: the conflicts of the routing, 100 each, and the penalty of the labelling | among rounds with more and more room |
   | `sound` | `conflicts` | whether a narrower drawing may be taken: not one with more conflicts than the first |
   | `narrow` | `width` | among the drawings tried to fit a width |
   | `small` | `area` | between overview mode's drawing and document mode's |

   These sums need no look at the lines, so `plainSums` of the evaluation gives them, and nothing else is measured. As
   soon as one order holds a sum that needs one, such as the corners, every round is measured in full by the evaluation that is handed in
   as `evaluate` (`test/evaluation.js`, DD-147); without one, such an order is an error.
   That is found out from the orders, once for each drawing asked for.

6. **What still decides and is no measure of the finished drawing**:

   | What | Where |
   |---|---|
   | conflicts and label penalty, reports of the makers of lines and labels: whether another round is tried, and the orders `room` and `sound` | `bestOfRounds`, `fittedToWidth` |
   | the work spent and the work allowed | `bestOfRounds`, the errors of the limit |
   | the width asked for: a drawing fits or does not, and one that fits is not given up for a smaller one | `fits` |
   | the least area that the other drawing of overview mode can have, before it is drawn | `smallerOfTwo` |
   | placed diagrams that are the same data: not drawn twice | `fittedToWidth`, `smallerOfTwo` |
   | evened lines that would change the size or the origin of the drawing are not taken (DD-136): both have to be the same, so neither is better | the evening at the end |

7. **The parts are handed in**, those of the tool unless others are given; a full evaluation comes in
   by the same door (DD-147). So a test can put plain functions with
   prepared results in their place, and see the rounds alone.

**Why the reports stay**: They say what the makers did not manage, and the drawing does not always show it. The
first round of this text reports a conflict, and its lines have no overlap in the measures; with twice more room the
conflict is gone:

```
swimlane
L = Lane
L: a --> L: b
L: c --5--> L: d
L: b --6--> L: d
L: d --7--> L: b
L: a --11--> L: c
L: c --13--> L: a
L: a --14--> L: e
L: b --17--> L: f
```

A label is alike: the labelling reports one that has no clear place on or beside its line, also where it then
finds a free spot close by, and the drawing shows no fault. Of 863 series of rounds of made-up diagrams and samples
the measured faults (overlaps, labels on a step, labels on a line) would have chosen another round in 191.

The two reports stay one number, weighed as before (DD-029). First the conflicts and then the labels gave the same
choice in all of about 1,400 series looked at, yet need not: a round with one conflict less and a penalty higher by 100
or more would win, and dense texts reach penalties of 200.

**What follows**: A round is plain data: what the parts gave, and the sums that the orders read. The lines are evened by a call of
labelling for the round that was chosen, no longer by a function that each round carries along. No drawing, no pass,
and no step of the search changes. Another order can be tried in one place.

**Limits**: An order with a sum that needs a look at the lines makes every layout slower. Measuring
a round in full takes 1 to 2 % of the time of the round.

**Alternatives considered**:
- The defaults of the modes in the integrating part too → they are options, known before anything runs; only the
  choice between two settings needs drawings
- The rounds in one list, made before the first is drawn → which one comes next depends on what the last one gave

- The order of DD-137 for the rounds → it would pay any size for one corner less (DD-137); what it may
  choose among would have to be settled first, and drawings would change
- Measuring only when two drawings are there to compare → less work, and a result without its measures

**Implementation**: `src/integrating.ts`, `src/layout.ts`, `src/evaluation.ts` (`plainSums`, `PLAIN_SUMS`),
`test/parts.json`. Tests in `test/integrating.test.js`.
