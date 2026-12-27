# DD-052: VS Code Markdown Preview

**Status**: Current.

**Question**: How can authors see a ```` ```swimlane ```` block as a diagram while they
write the Markdown, without running the CLI?

**Findings** (VS Code's `markdown-language-features` source):
- Extensions add markdown-it plugins with `"markdown.markdownItPlugins": true`; the
  preview activates the extension and calls `extendMarkdownIt(md)` from what `activate`
  returns (an async `activate` is awaited).
- The preview's markdown-it allows HTML and puts `data-line`, `class="code-line"`, and
  `dir="auto"` on every block token; the preview uses `data-line` to scroll with the
  editor.
- The preview does not sanitize HTML (only notebooks do); its content security policy
  allows inline styles and only scripts with its nonce, which includes scripts that
  extensions contribute with `markdown.previewScripts`.
- Contributed preview scripts are classic scripts, not modules.

**Decision**:
1. **An extension in `vscode/`** (`suiren-swimlane`, not part of the npm package): its
   `extension.cjs` loads the markdown-it plugin (DD-050) with `import()` and returns
   `extendMarkdownIt`. `vscode/prepare.mjs` copies the compiled library into
   `vscode/dist/` and builds `preview.js`, a classic script made from `suiren/interactive`
   that attaches it to the preview's body. `npm run vscode` builds, prepares, and packages
   a `.vsix` with `@vscode/vsce` (fetched by `npx`, not a dependency).
2. **Settings**: `suiren.mode` (default `document`), `suiren.theme` (default `auto`, which
   follows VS Code's color theme; corrected in DD-053, since a webview's
   `prefers-color-scheme` follows the operating system), `suiren.interactive` (default true). Screen reader
   text is Japanese when VS Code's display language is Japanese. A settings change
   refreshes open previews.
3. **The setting does not override the file**: a new layout option `defaultMode` is the
   mode for diagrams whose first line names none, below `mode` and the file
   (`mode` > file > `defaultMode` > `document`). The extension passes the setting as
   `defaultMode`, so `swimlane screen` in a block wins.
4. **The markdown-it plugin**, for this and for other setups, takes options as a function
   called for every block (settings can change without a new parser), and puts the block
   token's attributes (`data-line` and classes) on the diagram's wrapper or on the error
   message, so scroll sync works for diagrams too. (It did not inside a diagram: the page
   scrolled past it while the editor was in the block; fixed in DD-055.)
5. **Testing**: VS Code itself does not run in the tests. The fast tier runs `extension.cjs` with a fake `vscode` module in
   markdown-it set up as the preview sets it up. The visual check reproduces the preview in
   Chromium: the preview's content security policy, its body classes, the dark color
   scheme, and `preview.js` with a nonce; it checks that nothing is blocked, that the
   diagram and its connector tags take the dark colors, that `data-line` is kept, and that
   a connector tag moves focus to the other end. Each of these checks was seen to fail when
   the condition was broken on purpose.

**Found on the way**: connector tags (DD-049) stayed white in the dark and auto themes;
their rect and text now have classes that the dark style sets.

**Alternatives considered**:
- A custom webview that previews `.swim` files → useful later (TODO), but authors write
  diagrams inside Markdown first, and the built-in preview already follows the editor
- Rendering in the preview with a script (as Mermaid's extension does) → the diagram would
  be drawn after load and flicker on every edit; markdown-it output is part of the HTML
- Bundling the extension with esbuild → a new build tool for copying 15 files; the
  extension loads the library's own ES modules
- The setting as `mode` → would override `swimlane screen` written in a file, which the
  author chose on purpose

**Rationale**: Seeing the diagram next to its source turns writing a swimlane into a
quick loop, and it reuses the markdown-it plugin unchanged; the reproduction in Chromium
keeps the parts that could break (policy, script, theme, scroll sync) under test.

**Note, 2026-12-27**: point 1 has the packer fetched by `npx`. It is installed from a lock file of its own in
`tools/packer/` (DD-153).
