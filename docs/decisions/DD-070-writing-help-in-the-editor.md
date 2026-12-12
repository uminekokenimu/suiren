# DD-070: Help While Writing in VS Code: Completion, Rename, Fixes, Saving, and a Render Thread

**Status**: Current. Extends DD-053 (the `.swim` preview and problems), DD-055 (where
steps are written), and the check (DD-047, DD-065, DD-068).

**Problem**:
1. A step is its lane and its name: written again a little differently, it is a second
   step. The check finds that afterwards; nothing helped while typing, and a name was
   corrected by finding every place by hand.
2. The check says what to write (`'->' is no arrow; write -->`), and the writer still
   had to write it.
3. A drawing left the editor only through the command line.
4. The preview was laid out in the extension host, the one thread that all extensions
   share. The 1000-part sample takes seconds (about 7 s), and
   the host stood still for all of them, also for a text that had changed meanwhile.

**Decision**:
1. **The parser says where a name is.** Every mention in `locate()` (`NodeMention`)
   has `nameColumn` and `nameEndColumn`, the name past its lane and shape markers, and
   `laneWritten`. The editor used to search the line for the label, and found the
   alias of a lane named like its step (`Ship: Ship`).
2. **Fixes belong to the check.** `checkFixes(source, finding)` returns the ways to
   resolve one finding as edits (`SourceEdit`; `applyEdits()` applies them), so the
   command line, other editors, and programs can use them too:

   | Finding | Fix |
   |---------|-----|
   | `similar-names`, `variant-names` | One per spelling: every other spelling becomes this one |
   | `looks-like-arrow` | `-->` for `->`, `=>`, `→`; a space before a full-width arrow that follows kana |
   | `looks-like-label` | The label moves from the pipes into its arrow, of any kind |
   | `looks-like-shape`, `looks-like-lane` | Half-width brackets; the half-width alias |
   | `no-way-in`, `no-way-out` | `(Name)` or `((Name))` at the first mention of a plain step |
   | `empty-lane` | The lane's line is removed |

   A fix is offered only when the edited source still parses, which rules out one
   step with two shapes or two links. `preferred` marks what is very likely meant (an
   editor may apply it without asking): the fixes of syntax in a name, and the
   spelling written most often of names that look the same. Spellings of one name,
   loose ends, and empty lanes may be as intended and are never preferred.
3. **Completion offers what exists**: the lanes (inserted as `ALIAS: `, found by
   their names too), after `ALIAS:` the steps of that lane, after an arrow also the
   steps of the lane carried over (DD-047), the words of the first line, `link` and
   `legend` with the kinds of arrows. Nothing inside labels, comments, and link
   targets. The line being typed does not parse: it is left out, like other lines
   with errors, and a list that is still open is closed for the moment.
4. **Enter starts a new line in `.swim` files** (`editor.acceptSuggestionOnEnter` is
   `off` for the language by default; Tab accepts). In a program most names typed
   exist already; here most are new, the list matches loosely, and Enter at the end
   of a line would replace a new name by an old one without a word. Enter is also
   what ends a conversion of a Japanese input method. In Markdown, completion comes
   on request only, as Markdown's own does.
5. **Rename** (F2) changes a step's name everywhere it is written in its diagram, or
   a lane's alias at its definition and at every step that names it. It is refused
   unless the diagram after the edit is the diagram before with only that name
   changed (both are parsed and compared): a name that another step of the lane has,
   or that would be read as an arrow, a comment, a shape, or a lane, gives a message.
6. **Quick fixes** are the check's fixes for the problems this extension reported,
   in `.swim` files and in the blocks of Markdown files.
7. **Saving**: the SVG is the file that `suiren file.swim` writes (the file's name as
   the title, colors that follow the reader unless the theme setting names one), not
   the preview's look. For a PNG the preview's page draws that SVG on a canvas and
   sends the data back, since the extension host has none; its look is light unless
   the theme setting is dark, its density `suiren.export.pngScale` (2), less for a
   drawing larger than a canvas takes.
8. **A render thread.** `render-worker.cjs` draws previews and files to save. The
   queue in `swim.mjs` gives it one job at a time; the latest request for a document
   wins: one that waits is replaced, and one that is being drawn is stopped with its
   thread, and a new thread starts (a layout has no other way to stop). Without a
   thread, drawings are made in the host as before, with a line in its log. The
   preview's page comes without a diagram, says `ready`, and gets the drawing as a
   message with the editor's place; a bar shows after 0.4 s of waiting.
9. **The editor's API is checked by types.** `@types/vscode` is pinned to the version
   of `engines.vscode`, and a test compiles the extension against it, so a call that
   the oldest supported VS Code lacks fails the suite.

Measured with the 1000-part sample: the host's longest pause while the preview is
drawn is 4 ms instead of 7.3 s; its problems (parse and check, still in the host)
take 55 ms. The Markdown preview still draws in the host: markdown-it renders in one
call.

**Alternatives considered**:
- Fixes in the extension only → the check knows what it saw; `suiren check --json`
  and other tools would get none
- A rule per kind of fix for what is safe → parsing the result is one rule for all
- Rename as search and replace → the same name in another lane, in a label, in a
  comment, in the lane's alias
- Completion from the words of the file (VS Code's default) → parts of names, no
  lanes, steps of other lanes
- A rasterizer in the extension for PNGs (resvg, sharp) → megabytes of native code
  per platform in an extension without dependencies; the preview is a browser
- A PNG of what the preview shows → its zoom, VS Code's theme, and the marks of the
  cursor would be in the picture
- A flag that the layout checks to stop early → stopping points all through the
  core for one caller; a thread can be ended from outside
- A language server → a process and a protocol for five small providers; the
  functions in `swim.mjs` need no VS Code and can move behind one
- VS Code itself in the tests (`@vscode/test-electron`) → a download of 100 MB and a
  display per run; the types, the fake `vscode`, and the page in Chromium cover the
  API's shape, the logic, and the webview

**Rationale**: The mistakes the check finds are made while typing, so the help
belongs there: offer the name that exists, change a name in one go, apply what the
warning says. Each part is a function without VS Code (`swim.mjs`, `check.ts`),
tested as such, with a thin layer that hands it to the editor. And an editor that
waits for a drawing teaches people not to open the preview, so drawings leave its
thread.
