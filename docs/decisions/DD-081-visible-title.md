# DD-081: A Visible Title

**Status**: Current. Follows DD-058 (finding 9) and DD-080: the last of the
swimlane features, which finishes them.

**Problem**: A diagram had only an accessible title: the option `title` became the
SVG's `<title>` (default "Swimlane diagram"), the command line passed the file's name
and Markdown the first comment line of a block. Nothing was drawn. A picture that
leaves its page (a PNG in a slide, a PDF, an image on GitHub) did not say what it
shows.

**Decision**:
1. **A line `title Text`**, anywhere outside a list (usually at the top); everything
   after the word is the title, as with `phase Name`. The keyword rule is the one of
   `phase`, `group`, `note`, and `mark`: the word is a keyword only at the start of a
   line outside a list, followed by whitespace and then something that is not `=` or
   `:` (half or full width). So `title = Titles` defines a lane, `title: Step` is a
   step in lane `title`, and a line in a list is a member. Every such line was an
   error before, so no valid diagram changes its meaning. The text is taken as typed
   (full-width arrows in it stay as they are); ` # ` starts a comment.
2. **One title per diagram**: a second `title` line is a parse error at its place that
   names the line of the first (`details.line`); a line without text is an error.
   `ParseResult.title` holds the text, `SourceLocations.title` where the word stands.
3. **Drawn at the top left of the drawing area, in a band of its own** above
   everything else: above the lane names and the names of their groups, and with
   horizontal lanes above the band of the phase names too. Bold, in the color of
   text, `TITLE_SIZE_RATIO` = 4/3 times the size of the names of steps, rounded to
   whole pixels (19 px at the default 14, line height 25 px), with 12 px of free
   space above, below, and before the lines (scaled with the font size). Left-aligned
   with the left edge of the drawing (`offsetX`, so left of the lanes where a column
   of phase names stands), not centered: a centered title is out of view in a scroll
   box and moves when the width changes. Nothing else moves for it, but in the
   overview mode its band counts in the choice between two layouts (DD-126).
4. **It wraps to the width of the drawing**, with `wrapText` and the measure of the
   options, as names do (Latin between words, Japanese between phrases). A word wider
   than a line keeps a line of its own, and then the drawing area grows to the right
   (`width`), not the lanes; a word wider than two lines is cut where the basic
   line-breaking rules allow, as in a name (see Verification for why).
5. **Everything else keeps its coordinates.** The layout adds the title after the
   width fit (`withTitle` in `finishing.ts`, `titleBand` in `metrics.ts`): `offsetY`
   reaches further up by the band's height, for vertical lanes too, where it was
   absent; `LayoutResult.title` (`PositionedTitle`: text, lines, font size, line
   height, padding, size) carries the rest. A diagram without a `title` line is drawn
   byte for byte as before, and what honors the top edge follows: the size of the
   SVG, PNG, and PDF, the fitted width (the title wraps to it), the line anchors of
   the editor previews. The legend stays at the bottom.
6. **The title that is written is the diagram's accessible name**: the SVG's
   `<title>` holds it, also over the option `title`, which now names only a diagram
   without a `title` line; so the file name from the command line and the first
   comment line from Markdown never replace it. In Markdown the alt text of the image
   comes from it as well. **A screen reader hears it once**: the drawn text is in a
   group with `aria-hidden="true"`, since `<title>` says the same; a static image is
   named by its `<title>` and `<desc>` as before, an interactive figure by `<title>`.
7. **The scroll box** (`renderScrollable`) draws the title as a part of its own
   (`part: "title"`, an SVG hidden from assistive technology like the header) in a
   `<div class="suiren-scroll-title">` above the sticky lane names: it scrolls away
   with the content and the lane names stay in view. Its id is the body's with
   `-heading` (it was `-title`, which is the id of the body's `<title>`: an id stood
   twice in the box). The parts `header` and `body`
   leave the band out. With horizontal lanes the header and the body stand in a row
   (`suiren-scroll-row`, as wide as the diagram) below the title. Without a title the
   HTML is as before.
8. **Editor previews**: positions are measured below the band. In the Markdown
   preview a title line written above every step is an anchor at the top of the
   drawing (position 0); the `.swim` preview maps it to the top through the map's
   start at line 0. The Markdown preview's script keeps the lane names in view below
   the title, and the `.swim` preview zooms the title's SVG with the others.
9. **Colors**: one rule for the text (`.suiren-title-text`) in the dark and under
   forced colors, only where the title is drawn. Not interactive: nothing to select
   or focus.
10. **VS Code**: the grammar marks the word and the text (`keyword.other.title`,
    `markup.heading.title`), completion offers `title` at the start of a line where
    the diagram has none, and `renderDiagram` gives the title line as the title. The
    outline shows lanes and steps only, so the title is not in it. `suiren check` has
    no finding for it: a second title is a parse error already.

**Alternatives considered**:
- The first comment line as the title → comments are ignored by contract, and every
  diagram that begins with a comment would change
- Drawing the option `title` → the file name from the command line and the first
  comment from Markdown would appear in every existing picture
- A centered title → out of view in a scroll box, and it moves when the width changes
- The title inside the band of the lane names → it would stay in view in a scroll box
  and take that room for good
- A caption in HTML or Markdown outside the SVG → does not travel with the image
- The visible text named by `aria-labelledby` instead of hidden → the static image is
  labelled by `<title>` and `<desc>` together, and the band's SVG in the scroll box
  is hidden anyway; one way for every case is simpler
- An option to hide the title → the line can be commented out; no need so far
- A subtitle → no need so far; a second `title` line is an error, so a later form
  stays open
- Never cutting a word of the title → a URL in the title of a narrow diagram made the
  drawing six times as wide, nearly all of it empty

**Rationale**: A picture that says what it shows needs the title inside the picture.
Writing it as a line of the source keeps it with the diagram in every medium, and a
band of its own above everything else adds it without moving anything that was drawn
before.

**Verification**: 56 changes made on purpose to the built code of the title (the
parser's pattern, keyword rule, text, errors, and places; the size factor, padding,
line height, measure, wrap width, band height, and growth to the right; where the
layout adds it; the renderer's position, weight, lines, hiding, part, viewBoxes, name,
and color rule; the scroll box; Markdown's name, alt text, and anchor; the editor's
completion, preview title, and PNG size; the grammar) were each run against the fast
tier. 50 were noticed at the first run. Of the 6 left: the full-width `＝`/`：` after
the word, in the parser and in the grammar, got a test each; the header part's own top
edge for vertical lanes was the edge it has anyway and was removed; the text sliced
one character later and a second title kept instead of the first are the same program
(the slice is trimmed, and a second title is an error first). The last, the band of
the title kept out of the area of connector tags with horizontal lanes, is reached by
no random drawing (10,282 tags on 550 titled diagrams in the screen mode stay below
the band either way) and by the drawing that already held tags out of the band of the
phase names: with a title above, its two tags lay 49 px higher, on the names of the
phases; that test now has the title too. The invariants (`titleProblems`) hold every random layout to the band, and the
visual check measures the drawn title in its band (also in wide fonts), the sticky
lane names with the title scrolling away in both orientations, the accessibility tree
(the name heard once), scroll sync with a title on top, and the size of PDF files and
saved PNGs with one. A word wider than two lines is cut, as in a name: a title made of
one URL in a narrow random diagram would otherwise have made it six times as wide.

## Amendment: on the diagram's own fill

The title band and the legend strip stand outside the lanes, on the page. With the dark theme
on a white page (every PNG and PDF), or the light theme on a dark page, their text could not be
read. Each now has a background of its own in the theme's `laneFill` (`suiren-title-band`,
`suiren-legend-band`; `auto` follows through CSS), exactly as wide as the drawing. Each
reaches 2 units under the lanes and is drawn before them (the legend's background apart
from its group), so the lanes cover that overlap and share no edge with it, where a picture
scaled by a factor that is not whole let one row of the page through. A diagram with
neither a title nor a legend is drawn byte for byte as before. The drawing of a difference
gets them through the same functions; the title part of the scroll box, an SVG of its own,
keeps its exact size. This holds for the legend of DD-048 too.
