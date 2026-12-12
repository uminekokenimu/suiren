# DD-080: Emphasis Without Color

**Status**: Current. Follows DD-058 (finding 9) and DD-079: the fifth of the
swimlane features.

**Problem**: A diagram is often shown to talk about a few of its steps: the ones that
changed in this revision, the bottleneck, the step under discussion. There was no way
to point at them in the drawing. The look uses no color (DD-026), so the usual answer,
a colored fill, was not open.

**Decision**:
1. **A line `mark LANE: Step` emphasizes one step.** The reference is read as a `link`
   line's (shape markers optional, declares the step, a mention for rename). Marking a
   step twice is no error. Emphasis is temporary by nature, so it lives on lines of its
   own: adding and removing it is a diff of whole lines and leaves the flow lines alone.
2. **Drawn with an outline 2.5 times as thick (3.75 px instead of 1.5) and the name in
   bold** (`PositionedNode.marked`, the class `suiren-marked`). The name is measured as
   bold, so a marked step is as wide as its bold name needs; a note stays regular. No
   color, no fill, no pattern: it survives print, the dark theme, and forced colors.
3. **Inner lines keep their width**: the ring of an end, the sides of a subprocess, the
   cap of a cylinder, the icons of a timer and a message. Every shape stays
   recognizable. The cap of a cylinder covers the inner half of the thick top arc, so
   its top reads a little lighter than its sides; in the drawings that reads as the cap
   and was left so.
4. **A fork/join bar cannot be marked**: an error at the mark line, wherever the bar's
   shape is written. A line with an arrow is no mark line (the error of a flow line that
   begins with an unknown word).
5. **The interactive style keeps it**: a pointed or focused step gets 3 px; a marked one
   gets 4.5 px then, so it stays thicker than the others. Fading treats it like any
   other step. The description for screen readers says "Emphasized." (「強調表示。」).
6. **What it means is said in words** by the author: in a note (DD-078), a comment, or
   the text around the picture.

**Alternatives considered**:
- A marker inside the flow lines (`S: *Pick* --> …`) → it edits the flow for something
  temporary, and every place the step is written would have to agree
- Color or a fill → needs color; lost in print and in grayscale, and against the ink
  style (DD-026)
- A double outline → taken by the end and the subprocess
- A shadow → every step has a hard shadow already
- A legend entry for the emphasis → what it means differs from diagram to diagram and
  is better said in a sentence; not part of this change, and possible later as a
  `legend` form
- Thicker inner lines too → the ring of an end and the sides of a subprocess merge with
  a thick outline, and the shapes read alike

**Rationale**: Weight is the one visual difference that survives every medium the
diagrams go to, and a thicker outline with a bold name is seen at a glance without
changing the size or the place of anything else.

**Verification**: 14 changes made on purpose to the built code of the emphasis (the
parser, the bold measure and its cache key, the outline's width and class, the inner
lines of a subprocess, the rule of the interactive style, the description, the
editor's completion) are each noticed by a test at the first run. The color rules for
everything drawn (`test/limits.test.js`) see a marked outline in the dark and under
forced colors.
