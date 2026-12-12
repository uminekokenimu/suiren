# DD-073: Limits for Text Nobody Has Checked, and a Diagram That Follows Its Reader

**Status**: Current. Follows DD-058 (finding 8); builds on DD-066 (the work of a
layout is counted), DD-059 (control characters), DD-013 and DD-045 (accessibility).

**Problem**: Two kinds of readers were not served.

A service that draws what its visitors send had no way to say how much one request may
cost. Some lines took time that grows with the square of their length: from every `--`
that no arrow end follows, the arrow pattern read to the end of the line and found
nothing, and so did the pattern of a link line from every space, and the check's
pattern for a long katakana word from every letter. A line of 64 kB took 0.6 s (arrows
that begin and never end), 1.8 s (a link line with a run of spaces), 2.1 s (a katakana
name, in the check); at 300 kB, minutes. And nothing bounded a layout: the 1000-part
sample takes five seconds, and a dense diagram of a hundred steps takes seconds for
each of its passes (DD-066).

A reader who has forced colors on (a contrast theme of Windows) got a diagram in its
own colors: browsers leave the fills and strokes of an SVG alone, so a white drawing
stood on a black page, or, with `theme: "auto"`, the colors made for GitHub's dark
mode instead of the two the reader had chosen. A reader who asked for less motion
still got the fading of the interactive style.

**Decision**:
1. **Every line is read in time that grows with its length.** The patterns stay as the
   definition of the language; what changed is where they are tried:
   - arrows: a `--`, `..`, or `==` behind the last arrow end of its kind cannot begin an
     arrow and is blanked for the search (`arrowMatches`); labels are then read from
     the text itself, because a blank may lie inside the label of an arrow of another
     kind;
   - arrows typed in full width: each pattern is applied only up to the last closing of
     its kind;
   - link lines and lines that look like a lane are read by hand, from the end of the
     line and from its first `=` (`linkParts`, `laneLike`);
   - the check drops a long vowel mark at the end of a katakana word with a lookbehind
     instead of a pattern that begins at every letter.

   The cases above now take 1 to 45 ms. `test/limits.test.js` draws each at 300 kB
   within a bound, and compares the new scans with the old patterns on random lines.
2. **A carriage return alone ends a line**, like a line feed and like the two together:
   the line ends that editors and Markdown know. It used to stay inside its line,
   where a pattern's `.` stops at it and a scan by hand does not, so the two would
   have read such a line differently. One function gives the lines (`sourceLines`) to
   the parser, the check, the fixes (`applyEdits()`), and the Markdown functions, so a
   line number means the same in all of them; a Markdown document whose lines end with
   carriage returns is written back with them.
3. **`limits` bounds a layout**: `{ lanes, nodes, edges, work }`, each optional, in
   `LayoutOptions`, so `render()`, `renderScrollable()`, `renderMarkdown()`, and the
   plugins take it.
   - A diagram with more lanes, steps, or arrows is refused before any work, with a
     `LayoutError` whose details name the limit (`{ limit: "nodes", value: 512, max:
     200 }`).
   - `work` bounds the routing, where the time of a layout goes, in steps of the
     router's search (DD-066 counts them already). A diagram that needs more for its
     first drawing is refused (`{ limit: "work", max }`). Once a drawing exists, the
     passes that look for a better one (more room for the arrows, a narrower fit to
     `maxWidth`) end when the work is used up, and the best drawing so far is returned:
     with the limit one step under what `richDiagram(45)` takes in four passes, the
     result is the drawing of its first three.
   - The length of the source is the caller's check (`source.length`), one line before
     the call. Reading is linear now, so that check bounds it.
4. **`theme: "auto"` follows forced colors**: after the dark colors, a block
   `@media (forced-colors: active)` gives every element the system's colors: `Canvas`
   for surfaces, `CanvasText` for lines and text, `LinkText` for links, the start and
   end filled with `CanvasText` and lettered in `Canvas`, no shadows. A theme that was
   chosen (`"light"`, `"dark"`, custom colors without `"auto"`) stays as chosen. The
   previews of the VS Code extension choose light or dark from the editor's color
   theme (DD-052), a high contrast theme included, and so stay as they are.
5. **The interactive style does not fade for a reader who asked for less motion**
   (`@media (prefers-reduced-motion: reduce)`: no transition). Highlighting itself
   stays; it is information, not decoration.
6. **Every element that is drawn in a color has a rule in the automatic theme.** Writing
   the forced colors showed three that had none and kept the light colors in the dark:
   the dots where lines join, the patches of dashed lines at crossings, and the text of
   the legend, which was dark on a dark page. A test reads the SVG of diagrams with
   every part and requires a rule for each fill and stroke in both blocks; the browser
   check requires that with forced colors nothing computes to a color of its own.

**Alternatives considered**:
- A limit in seconds → the same text would be drawn on one machine and refused on a
  slower or busier one, and no test of it could be stable. Steps of the search are
  counted the same everywhere; a million of them take about a second, which is enough
  to choose a number
- Stopping a layout from outside (a worker that is terminated, as the VS Code
  extension does, DD-070) → right for an editor, and still possible for a server; but
  it needs a thread per drawing and gives no drawing at all, where the limit returns
  the best one so far
- A limit on the length of the source among the limits → the parser has no options,
  Markdown has one text with many diagrams, and `source.length > n` is clearer at the
  caller than any name for it
- A carriage return alone read as a space, like the other control characters (DD-059)
  → it was tried first, and it drew a file with the line ends of the classic Mac OS as
  one lane with a very long name and no steps, without a word. Before, such a file was
  an error that named a wrong line; as line ends it draws like any other file
- Limits by default → every diagram that draws today must draw tomorrow; the 1000-part
  sample is a legitimate diagram and takes five million steps
- Replacing the patterns by a tokenizer written by hand → the patterns are the
  language's definition and are tested as such (grammar and property tests); the scans
  only keep them from being tried where they cannot match, and a test compares both
- Forced colors for every theme → someone who chose colors (a brand, a print) should
  get them; `"auto"` is the theme that promises to follow the reader
- `forced-color-adjust: auto` on the SVG and no rules → the browser would then paint
  every fill and stroke with one color, text on top of shapes of the same color
- Classes on the dots and patches instead of rules for what is inside their group →
  the drawings of the other themes would change for a selector that is not needed

**Rationale**: Text that nobody has checked needs two things: that reading it cannot
cost more than its length, and that drawing it can be given a ceiling that means the
same on every machine. Both are now true without changing what any diagram looks like:
the layouts of generated diagrams are the same as before, and sources with random
damage differ only where a carriage return stands alone. A diagram that claims to follow
its reader has to follow the reader who needs it most, and the test that came with it
found three places where it did not even follow the dark.

**Verification**: 44 changes made on purpose to the scans, the limits, the line ends,
and the styles are each noticed by a test, and 19 more to the styles by the test of the
rules or by the browser check. `npm run test:visual` draws a diagram with every shape, a legend, dots,
a patch, and connector tags under forced colors (light and dark system colors) and
reads the computed colors back, and reads the transition with and without reduced
motion.
