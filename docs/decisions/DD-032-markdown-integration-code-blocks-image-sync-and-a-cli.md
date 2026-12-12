# DD-032: Markdown Integration — Code Blocks, Image Sync, and a CLI

**Decision**:
- A diagram in Markdown is a fenced code block whose info string is `swimlane` (optionally `swimlane NAME`). The first comment line of the block is its title and alt text.
- `renderMarkdown(markdown)` replaces each block with inline SVG (`<div class="suiren-diagram-block">`), for static site generators and previews that accept HTML. A broken block stays visible as code, preceded by an error message with its document line.
- `syncMarkdownImages(markdown)` returns SVG files and the document with an image link for each block between `<!-- suiren:begin NAME -->` and `<!-- suiren:end -->` markers: an existing region with that name is updated wherever it is (so it may sit above a block folded into `<details>`), a region directly after the block is replaced (renamed blocks), otherwise a region is added after the block. Re-running changes nothing unless a diagram changed. Unnamed blocks are numbered with a prefix (the file name in the CLI). Both default to the auto theme.
- `suiren` (bin, `src/cli.ts`, the only Node-only module): `suiren file.swim...` renders SVG files; `suiren markdown file.md...` syncs Markdown; `--check` writes nothing and exits 1 when anything is out of date; exit 2 for wrong usage; errors as `file:line:column: message`. A `prepare` build lets `npx github:uminekokenimu/suiren` work while the npm name is on hold. `examples/markdown/` shows both layouts and a GitHub Actions workflow that commits updated diagrams.

**Alternatives considered**:
- Replace the code block with the image → Loses the editable source; keeping both makes the document its own source of truth
- Hash-based file names → Change on every edit and leave stale files; names from the info string are stable
- markdown-it / remark plugins now → `renderMarkdown` covers the same need as a pre-processing step without depending on a Markdown library; plugins can wrap it later as separate packages (built in DD-050, as subpaths of this package)

**Rationale**: GitHub cannot run custom renderers, so on GitHub diagrams must be image files; the sync keeps them next to their source and makes "forgot to re-render" a CI failure. Sites that do run code get inline SVG with working links and interaction.
