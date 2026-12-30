# Suiren Swimlane Diagrams for VS Code

Diagrams from text, while you write them:

- **`.swim` files**: colors for lanes, arrows, labels, and shapes; a live preview beside the
  editor (**Suiren: Open Preview to the Side**, `Ctrl+K V`, or the button at the top
  right); problems (parse errors and likely mistakes such as one name written two ways)
  where they are; an outline of lanes and steps (`Ctrl+Shift+O`).
- **Markdown**: ```` ```swimlane ```` code blocks are colored the same way, drawn in VS
  Code's built-in Markdown preview (**Open Preview to the Side**), and checked for problems.
- **While you write**: the lanes and the steps that exist are offered, a step or a lane
  is renamed everywhere (`F2`), and the light bulb fixes what a warning describes.
- **Saving**: **Suiren: Save Diagram as SVG…** and **as PNG…**, also as buttons in the
  preview.
- **Changes**: **Suiren: Show Changes Since the Last Commit** draws what changed in a
  `.swim` file since its version in git HEAD (added parts marked +, removed ones dashed
  and marked −, changed ones ~), with the changes in words above: what `suiren diff`
  draws. It compares the text in the editor, unsaved edits included, and reads HEAD
  through VS Code's own Git; run it again after more edits.

````markdown
```swimlane order-flow
# Order flow
C = Customer
S = Sales
C: (Order) --> S: <In stock?> --yes--> S: Ship --> C: ((Received))
S: <In stock?> --no--> C: Backorder notice
```
````

In the previews:

- The diagram follows the editor as you type; the Markdown preview also scrolls with it.
- A mistake shows with its line and column; the `.swim` preview keeps the last good
  diagram, faded, under the message, and clicking the message selects the place.
- A diagram in the Markdown preview is drawn within limits: 40 lanes, 300 steps, 300 arrows,
  and 400,000 steps of the work of routing them. A larger one shows an error and its source;
  as a `.swim` file it has no such limits.
- The `.swim` preview draws on a thread of its own. A drawing is stopped when its preview is
  closed, and after 60 seconds, which the preview then says.
- The previews follow the editor: scrolling, and the step under the cursor, which is
  marked and scrolled into view while you type; scrolling the `.swim` preview scrolls the
  editor back. In the Markdown preview, the lane names of a tall diagram stay in view.
- A `title` line is drawn above the lane names and scrolls away with the diagram.
- The `.swim` preview zooms: Ctrl+wheel (Cmd+wheel, or a pinch) around the pointer, the
  buttons above the diagram (−, 100%, +, **Fit** for the whole diagram, **Width**), or
  Ctrl+= / Ctrl+- / Ctrl+0 while it has focus. Fit and Width follow the panel's size; the
  zoom is kept with the panel.
- Each diagram in the Markdown preview zooms by itself: the same buttons above it, or
  Ctrl+wheel (Cmd+wheel, or a pinch) over it. Its zoom stays while you edit, and the
  preview keeps following the editor at every zoom. (VS Code's Markdown preview gives an
  extension no way to bind keys there.)
- Clicking a step in the `.swim` preview selects where it is written; clicking a linked step
  opens its target (`x.svg` opens `x.swim` when it exists): a web page, a mail address, or a
  file inside the folders that are open in VS Code. A file anywhere else is not opened, and a
  message names its path.
- Pointing at a step highlights its arrows; clicking or Tab traces its whole path; the arrow
  keys walk the flow; in the screen mode a tag at a long arrow moves to its other end.
- Colors follow VS Code's light or dark color theme.

While you write:

- **Completion**: at the start of a line and after an arrow, the lanes (as `S: `, also
  found by typing the lane's name) and the steps of the lane carried over; after `S:`,
  the steps of that lane, so a step is named again exactly as it was written; after
  `S+`, the other lanes, and after `S+L:`, the steps across exactly those lanes. Also the
  words of the first line (`swimlane screen horizontal`), `link`, `legend` with the
  kinds of arrows, `phase` with the phases that exist, `group` with the lanes that
  are in no group yet, and `note` and `mark` with the lanes and steps as after `link`
  (nothing in the text of a note), and `title` where the diagram has none; the first
  line also offers `numbered`. The `title` line and its text are highlighted, and so is every lane of a step across lanes (`S+L+C:`). In `.swim` files the list comes as you type and **Tab** accepts;
  **Enter** always starts a new line, because most names you type are new ones (set
  `editor.acceptSuggestionOnEnter` for `[swimlane]` to change that). In Markdown, press
  `Ctrl+Space` inside a block.
- **Rename** (`F2`) on a step's name changes it everywhere in its diagram; on a lane's
  alias, at its definition, at every step that names it (inside `S+L+C:` too), and on the
  line of its group.
  Note and mark lines name their step too, so a rename changes them.
  A name that another step in one of its lanes already has, or that would be read as an
  arrow, a comment, or a shape, is refused with the reason.
- **Go to Definition** (`F12`) on a step leads to where it is first written, on a lane's
  alias to its definition; **Find All References** (`Shift+F12`) lists every place it is
  written. Both also in Markdown blocks. The outline keeps the lanes and steps while a
  line is half typed.
- **Ids of steps** (`S@5: Receive`, then `@5`, in a text with a line `ids`): pointing at
  an id shows the step's name, its lane, and its shape when it is not a plain step;
  typing `@` offers the ids with their names, found by either; Go to Definition leads
  from an id to the name, and Find All References lists the ids too. The preview follows
  a line that has only ids. A rename starts at the name, not at an id.
- **Quick fixes** (`Ctrl+.` on a problem): write one spelling everywhere for a name
  written two ways, `-->` for `->` or `→`, a label between pipes moved into its arrow,
  half-width brackets and aliases, a start `(Name)` or an end `((Name))` for a loose
  end, and the removal of a lane without steps.
- **Saving**: the SVG is the file that `suiren file.swim --locale en` writes (`--locale ja` where
  VS Code is in Japanese; its colors follow the
  reader's light or dark mode unless `suiren.theme` names one); the PNG is light unless
  `suiren.theme` is `dark`, at twice the size for sharp screens and print
  (`suiren.export.pngScale`). The file is proposed next to the `.swim` file.
- A large diagram is drawn on a thread of its own: the editor stays free, a bar in the
  preview shows that a drawing is on its way, and a drawing of a text you have changed
  meanwhile is dropped.

The DSL is described in [docs/DSL.md](https://github.com/uminekokenimu/suiren/blob/main/docs/DSL.md).
GitHub cannot run this extension: to show the diagrams there as images, run
`npx https://github.com/uminekokenimu/suiren/releases/download/v0.4.0/suiren-0.4.0.tgz markdown README.md` (see the
[guide](https://github.com/uminekokenimu/suiren/blob/main/docs/GUIDE.md#writing-diagrams-inside-markdown)).

## Settings

| Setting | Default | Meaning |
|---------|---------|---------|
| `suiren.mode` | `document` | `document`, `screen`, or `overview` for blocks whose first line names no mode (`swimlane screen` in a block wins) |
| `suiren.theme` | `auto` | `auto` follows VS Code's color theme; `light` or `dark` |
| `suiren.interactive` | `true` | Hover highlighting, path tracing, keyboard walking, and connector tags |
| `suiren.problems` | `all` | Problems for `.swim` files and swimlane blocks: `all`, `warnings` (without notes), or `off` |
| `suiren.preview.scrollPreviewWithEditor` | `true` | The `.swim` preview follows the editor's scrolling and cursor (the Markdown preview follows `markdown.preview.scrollPreviewWithEditor`) |
| `suiren.preview.scrollEditorWithPreview` | `true` | Scrolling the `.swim` preview scrolls the editor |
| `suiren.preview.markEditorSelection` | `true` | Mark the steps on the cursor's line in the `.swim` preview (the Markdown preview follows `markdown.preview.markEditorSelection`) |
| `suiren.export.pngScale` | `2` | Pixel density of saved PNG files, 1 to 4; a very large diagram is drawn at less, as much as a canvas takes |

Screen reader text, the problems with the titles of their quick fixes, the errors of the
preview, and the extension's own texts (the names of its commands, the descriptions of
its settings, its notices, the details of completion) are in Japanese when VS Code's
display language is Japanese, otherwise in English.

## Building from source

The packer (`@vscode/vsce`) is not installed by `npm install`: `npm run vscode` installs it
from its own lock file in `tools/packer/`.

```
npm install
npm run vscode      # build, copy the library into vscode/dist/, and package suiren-swimlane-<version>.vsix
code --install-extension vscode/suiren-swimlane-0.4.0.vsix
```
