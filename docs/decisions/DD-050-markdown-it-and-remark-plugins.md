# DD-050: markdown-it and remark Plugins

**Status**: Current.

**Question**: Static sites built with markdown-it (VitePress, Eleventy) or unified/remark
(Astro, Gatsby, Next.js with MDX) render Markdown in their own pipeline. With only
`renderMarkdown()` they need a pre-processing step before the site's Markdown renderer
runs. Can ```` ```swimlane ```` blocks render inside those pipelines instead?

**Decision**:
1. **Two plugins in this package**, as subpath exports: `suiren/markdown-it`
   (`markdownItSuiren`) and `suiren/remark` (`remarkSuiren`), also exported from the main
   entry. Both turn a ```` ```swimlane [NAME] ```` block into the same HTML as
   `renderMarkdown()`: a scroll box with sticky lane names (DD-037), the first comment line
   as title, the auto theme by default, and every layout and render option (modes, DD-049,
   included).
2. **No runtime dependency**: the plugins describe the few members of markdown-it and of
   the Markdown syntax tree they use as interfaces. markdown-it's fence rule is wrapped
   (other fences go to the rule that was there); the remark transformer walks the tree
   itself and replaces `code` nodes whose language is `swimlane` with `html` nodes, at any
   depth (lists, block quotes).
3. **Errors stay visible and are reported**: a broken block shows the error with its line
   and column in the document, then its source as code (as in `renderMarkdown()`). Both
   plugins call `onError`, so a build can fail; the remark plugin also adds a warning to
   the file (`file.message`), which unified tools print.
4. **IDs**: named blocks use their name; unnamed blocks are numbered per document
   (markdown-it: per `env` object of a render call; remark: per tree). `idPrefix` keeps
   documents apart when several share one page.
5. **One shared function**: `renderSwimlaneHtml(source, { name, startLine, ... })` renders
   one block to HTML and returns the error, for other Markdown tools.
6. **Testing**: markdown-it (7 small packages) is a development dependency, so its plugin
   is tested in the real parser. The remark plugin is tested on syntax trees as
   remark-parse makes them; the unified pipeline (remark-parse, remark-rehype, rehype-raw,
   rehype-stringify; about 70 packages) was checked once by hand and is not added.

**Alternatives considered**:
- Separate packages (`markdown-it-suiren`, `remark-suiren`) → would need their own npm
  names while the package is not on npm, and versions to keep in step; the
  plugins are small and add no dependencies, so subpaths cost nothing
- Depending on `unist-util-visit` and the plugin type packages → a runtime dependency
  (DD-001) for a ten-line tree walk
- Emitting hast nodes (`data.hName`) from the remark plugin instead of raw HTML → the
  diagram is an SVG with styles and IDs; building it as a hast tree would duplicate the
  renderer. Raw HTML needs `allowDangerousHtml` and rehype-raw, which the docs show
- A rehype plugin → works on HTML, where the fence's info string is only a class name and
  the source position of an error is harder to keep

**Rationale**: Sites keep one Markdown pipeline and get diagrams with working links,
interaction, and sticky lane names; nothing new needs to be installed beyond suiren itself.
