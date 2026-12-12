# DD-053: VS Code: .swim Files (Highlighting, Preview, Problems, Outline)

**Status**: Current.

**Question**: The Markdown preview shows ```` ```swimlane ```` blocks (DD-052), but a `.swim`
file in VS Code is plain text: no colors, no picture, and mistakes only show when the CLI
runs. What does editing a diagram need?

**Decision**:
1. **A language and its grammar**: `swimlane` for `.swim` files, with a TextMate grammar
   (`vscode/syntaxes/swimlane.tmLanguage.json`) for the header words, lanes, lane
   references, the kinds of arrows and their labels, shape markers, lists, links,
   legends, and comments. An injection grammar colors ```` ```swimlane ```` blocks in
   Markdown the same way. `<` and `>` are not brackets in the language configuration, so
   bracket colorization leaves arrows alone; `#` comments toggle with `Ctrl+/`; lists fold.
2. **A live preview** (**Suiren: Open Preview to the Side**, `Ctrl+K V`, the editor title
   button, or the explorer menu): a webview beside the editor with the diagram in a scroll
   box with sticky lane names, updated 250 ms after typing stops, in place, keeping the
   scroll position. An error shows above the last good diagram, which stays, faded;
   clicking the error selects its place. Clicking a step selects where it is first
   written; clicking a linked step opens its target (a link to `x.svg` opens `x.swim`
   when that exists, so linked diagrams can be followed). The preview is restored after a
   reload and redrawn when its tab is shown again (a hidden webview loses its content). Its content security policy allows only its own script with a nonce and inline
   styles, like VS Code's previews.
3. **Problems**: parse errors and the findings of `suiren check` (DD-047) for `.swim` files
   and for the swimlane blocks of Markdown files, at their line and column in the file
   (indented fences included). Setting `suiren.problems`: `all` (default), `warnings`
   (without notes), or `off`.
4. **Outline**: lanes and their steps (Ctrl+Shift+O), from where they are written.
5. **`locate(source)`** in the core: where each lane is defined and each node first
   mentioned (line and column), in parse order. `parse()` is unchanged, so a list and the
   lines written out still give identical results (DD-047). `checkDiagram` uses it, so
   findings point to the exact place and have a column; `suiren check` prints
   `file:line:column:` like parse errors.
6. **Colors follow VS Code's color theme**: a webview's `prefers-color-scheme` follows the
   operating system, not VS Code's theme (VS Code sets Electron's `themeSource` to
   `system` unless `window.systemColorTheme` says otherwise), so `auto` in DD-052 drew
   light diagrams in a dark editor on a light system. The extension now resolves `auto`
   from the active color theme (dark and high contrast: dark) for both previews and
   redraws them when the theme changes.
7. **Following the editor**: added in DD-055 (scroll sync, the step under the cursor).
8. **Pure parts apart**: `vscode/swim.mjs` (page, rendering, problems, outline, places,
   links) needs no VS Code and is tested directly; `extension.cjs` only turns its results
   into VS Code objects.

**Testing**: the grammar runs in `vscode-textmate` with the Oniguruma engine (new
development dependencies: 2 packages, no dependencies of their own, MIT), as in VS Code,
and is held to the parser: on every sample the labels, lane references, and decisions it
marks are the ones the parser reads. The injection grammar was also run once against VS
Code's real Markdown grammar. The extension runs against a fake `vscode` module
(`test/fake-vscode.js`): problems as files change, the outline, the preview's page and
messages, links, restoring, theme changes. The visual check opens the preview's page in
Chromium under its own policy with `acquireVsCodeApi` stubbed, and reproduces the
Markdown preview with VS Code dark on a light system. Every check was seen to fail when
the condition was broken on purpose.

**Found on the way**: a new sample in the screen mode put a connector tag (DD-049) partly
outside the drawing; tags now stay inside it (a test draws every sample in the screen
mode, both orientations).

**Limits**: a ```` ```swimlane ```` fence indented inside a Markdown list item is not
colored (the Markdown grammar strips the indentation before the injection sees it, as for
other injected languages). VS Code itself does not run in the tests; the `.swim`
preview was checked in it by hand (its zoom, which shares `vscode/zoom.js` with the
Markdown preview, and the sideways scrolling of horizontal lanes with a title; DD-094).

**Alternatives considered**:
- A language server (LSP) → the same features with a second process and a protocol; the
  extension runs the library directly, and the pure functions can move into a server
  later if other editors need them
- Rendering the preview with the Markdown preview (a virtual Markdown document) → no click
  to source, no restore, and Markdown's scroll sync does not fit a diagram
- Semantic tokens from the parser instead of a TextMate grammar → exact, but only after the
  extension starts and only for whole files; the grammar colors at once, also inside
  Markdown code blocks, and the parity test holds it to the parser
- Adding line numbers to `ParseResult.nodes` → would break the equality of lists and lines
  written out, and every consumer would see positions it does not need

**Rationale**: Writing a diagram is a loop of typing and looking. Colors make the
structure visible in the text, the preview shows the drawing as it changes, and problems
show mistakes where they are made, for people and for coding assistants that read the
editor's problems.
