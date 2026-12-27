# DD-142: Labelling as One Part

**Status**: Current. It is about labelling, a part of [DD-138](DD-138-the-parts-and-who-may-use-whom.md), which
reads the request to the routing ([DD-141](DD-141-the-request-to-the-routing.md)).

**Question**: The labels were placed from the steps of the layout and from five sizes out of the planning.
The lines were evened (DD-136) from the input of the router, which the layout made a second time for that,
and it handed the evening a function that asks the labels. Placement took the size of a label from the
labelling. So neither could be used on lines that did not come from this layout. What does labelling
read, what does it give, and does the evening belong to it?

**Decision**:
1. **Labelling is one part with two entrances**, both in `src/labelling.ts`:
   `label(request, lines, content, placed, settings)` gives `Labels`, a box for each arrow and the penalty
   that it reports of its own work; `even(request, lines, labels, content, placed, settings)` gives `Drawn`,
   the lines and the boxes as they are drawn. All of it is plain data that JSON carries unchanged.
2. **What it reads**:

   | From | It reads |
   |---|---|
   | the request | the boxes and their outlines, which box each link leaves and enters, and, for the evening, the lines down the flow with the boundary they stand about |
   | the lines | the line of each arrow |
   | the content | the texts of the arrows |
   | the placed diagram | the font size of the labels, the height of the header, and whether the lanes are turned |
   | the settings | how text is measured |

   It asks for the outline of a box and not for the type of a step: beside a diamond's tips there is room for
   a label (DD-062), whatever the diamond means.
3. **The evening belongs to labelling.** A line may move only where its labels find a place, so each move has
   to ask for the labels. Apart from them it needs a function handed over, and a function is no plain
   data. Inside one part it is a call like any other. The layout asks for it once, for the drawing that it
   chose.
4. **The sizes of labels stand with the other sizes**, in `src/labelsizes.ts`: the tag around a text, and the
   straight line that a label needs (DD-063). Placement makes room by them and labelling places by them, and the
   two may not use each other.
5. **How near two lines may run** (`CLOSE_RUN_GAP`, `CLOSE_RUN_LENGTH`) stands in `src/spacing.ts` for the same
   reason: the routing mends lines by it, and the evening may not undo that.

**What follows**: No drawing, no pass, and no step of the search changes. Texts can be put on lines written by
hand, between boxes that are no swimlane. The words of the router stay inside the routing, and nothing of the
planning leaves placement.

**Limits**:
- The penalty is one number for two faults, a label with no clear place at its line and one with no place there at all.
- The texts and the links have to be in the same order, one for one; it is not checked.
- Evening is not refused for lines in conflict: the layout does not ask for it then.

**Alternatives considered**:
- The evening as a part of its own, between routing and labelling → it would need the labels, and they the lines
- The texts of the labels in the request → the routing does not need them; it is told which links are `labelled`
- The size of each label in the placed diagram → it would hold a measure of text, which nobody writes by hand
- The sizes of labels in `metrics.ts` → a file near the length at which the modules of the layout are cut

**Implementation**: `src/labelling.ts`, `src/labels.ts`, `src/routeslide.ts`, `src/labelsizes.ts`,
`src/spacing.ts`, `src/forms.ts` (`Labels`, `Drawn`), `src/layout.ts`. Tests in `test/labelling.test.js` and
`test/slide.test.js`.
