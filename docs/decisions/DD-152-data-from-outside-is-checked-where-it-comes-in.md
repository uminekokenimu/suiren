# DD-152: Data From Outside Is Checked Once, Where It Comes In

**Status**: Current. It goes on from [DD-108](DD-108-one-rule-for-option-values.md), whose rule holds for
options alone.

**Question**: A program may hand the package more than text and options: content that it made or changed by
hand, as `parse` gives it, and a drawing, as `layout` gives it. Wrong data ended in a bare `TypeError`
somewhere inside, which names nothing the caller wrote, or was drawn: two steps with one id, a step in no
lane, a bar across lanes, `x="NaN"` in the SVG. Where is such data checked, and against what?

**Decision**:
1. **Every door has its check, and it is called there alone.** What comes in from outside is checked once,
   where it comes in; inside, the parts trust each other and check nothing again.

   | What comes in | Where | What it is refused with |
   |---|---|---|
   | the text of a diagram | the reading (`parser.ts`) | a `SwimlaneProcessingError` with line and column |
   | options | the first lines of every exported function (`options.ts`, DD-108) | a `RangeError`: `Option 'theme' must be …` |
   | content handed to `layout`, `suggestLaneOrder`, `suggestLaneSwap` | these functions in `index.ts` (`checkContent` in `entrance.ts`) | a `RangeError`: `Argument 'content.nodes[2].lane' must be …` |
   | a drawing handed to `renderLayout`, `scrollableHtml`, `lineAnchors` | these functions in `index.ts` (`checkDrawing` in `entrance.ts`; `lineAnchors` reads the steps alone and asks for those alone, `checkSteps`) | a `RangeError`: `Argument 'drawing.nodes[2].x' must be …` |

2. **The door is `index.ts`.** Its functions check and call the function of the same name inside. The
   package's own functions (`render`, Markdown, the scroll box, the difference, the trial drawings of the lane
   swap) use the inner ones: what they hand on comes from `parse` or the layout. A test holds that no other
   file calls the checks.
3. **A refusal names the field and what was expected**, in the form of the options' messages, with the way to
   the part: the first thing that is wrong, in the order lanes, steps, arrows, groups, phases, legend.
4. **Content is refused when it would end in an error of the language or be drawn wrongly**, and for nothing else: a part
   or a list that is missing; a field that is read as a text and is none; a word that the notation does not
   have (`type`, `line`, `heads`, `change`, `mode`, `orientation`); an id or an alias that is there twice; a
   lane or a step that is named and not there; a bar across lanes; the lanes of a step across lanes in
   another order than the lanes'; a lane in two groups, a group of no lane; a link that may not be written
   into a drawing (`isSafeLink`, which the reading asks too).
5. **A drawing is refused when it could not be written, or only as a broken SVG**: a place or a size that is no
   finite number, a list that is missing, an arrow without one of its ends, a text, a word, or a link as in
   content. Whether the drawing makes sense (a step outside the lanes, an arrow that ends beside its step) is
   not asked.
6. **An option is checked for the place it is written to.** Texts and `colors` go into attributes and
   elements, where escaping keeps them whole. `darkColors` go into a style sheet under the theme `"auto"`,
   where a value could end its rule and add others: one that holds `;`, `{`, `}`, `<`, `>`, a quote, a
   backslash, `/*`, a line break, or another control character is refused, under every theme. `idPrefix` is cut
   down to letters, digits, `_`, and `-`, and `maxHeight` takes a length alone (DD-108).
7. **What was drawn rightly passes**, though no text gives it: fields that the check does not know, `null`
   where it reads as left out, a decision across lanes, a phase that a step names and that is not listed, an
   alias in a group that no lane has. Everything that `parse`, `unitedDiagram`, and `layout` give passes, also
   after a round through JSON; a test holds this for the examples and the generated diagrams.

8. **What passes and is easy to miss is shown.** A name may hold a character that shows nothing, such as a
   zero-width space. The check writes it as its code in every message and title that quotes the name, as in
   `Review<U+200B>` (`unseenAsCodes`, for both languages at the one place where a finding gets its words); the
   edits of a fix write the name itself.

**Consequences**: One walk over the data for each call: of a diagram of 150 steps a tenth of a
millisecond for the content and two tenths for the drawing, where the layout takes hundreds. The lanes of a
step across lanes in the wrong order were put right by `laneOrder: "auto"` before; they are refused with
every order now, since a check that depended on an option would let a fault through until the option changes.

**Alternatives considered**:
- The check inside `layout.ts` → every function of the package that lays out would check what `parse` just
  gave, and the lane swap would do so for every trial
- Checks where each part reads the data → the same question asked in many places, and one that is forgotten
- A check against the whole form, with every field it knows and no other → content that carries a program's
  own fields, or that was drawn well with less, would be refused

**Implementation**: `src/entrance.ts`, `src/index.ts`; `argumentError` in `src/options.ts`, `isSafeLink` in
`src/helpers.ts`. Tests in `test/entrance.test.js`, `test/options.test.js` (the colors),
`test/escaping.test.js` (the links), and `test/check.test.js` (the codes).

**Note, 2026-12-27**: a character that shows nothing by itself but is part of what is seen is not written as
its code: a variation selector directly behind a pictograph, the digit or sign of a key cap, an ideograph or a
Mongolian letter; a zero-width joiner between two pictographs (a variation selector or a skin colour may stand
before it); and U+200C or U+200D between two letters or marks of a script that joins its letters (Arabic,
Syriac, Mongolian, N'Ko, Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam,
Sinhala). Which names count as the same (`withoutUnseen`) is as before.

**Note, 2026-12-27**: point 5 has one exception on the content: where the renderer looks a step up by the name
an arrow gives it, an arrow that names no step of the drawing is refused. It does so for every arrow of an
interactive drawing (`interactive: true`), and for the arrow of a connector, whose tag shows the name.

**Note, 2026-12-27**: a message of the reading writes what it quotes from the source in the same way, at the one
place where such a message gets its words.

**Note, 2026-12-27**: a value of `darkColors` that leaves a `(` or a `[` open is refused too (point 6): the block
it opens would swallow the rules behind it. A `{` is refused by itself.
