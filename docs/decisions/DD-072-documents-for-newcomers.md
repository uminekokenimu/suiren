# DD-072: Documents for Newcomers: a Short README, a Guide, a Cookbook

**Status**: Current. Follows DD-058 (finding 8).

**Problem**: The README had grown to 260 lines with paragraphs of 600 characters: every
feature of thirty changes, in the order they were built. Someone new could not tell in
a minute what suiren is, and someone looking for an option read prose. There were
samples of whole processes, and no place that showed the five lines for "an approval
that can be sent back". Two defaults in the code's comments had gone stale (lane
padding 40, row height 80; the code says 50 and 100), and nothing compared documents
with code beyond the names of exports.

**Decision**:
1. **The README answers three questions**: what is it (ten lines of source and their
   picture), why would I use it (six sentences), how do I start (the command, Markdown,
   code, VS Code). Then the language in a table of ten rows, four pictures of the
   gallery, and a table of where to read on. About 120 lines.
2. **`docs/GUIDE.md` is the reference for using it**: options as tables (layout,
   drawing, scroll box and Markdown), fonts, colors, modes, interaction, Markdown, the
   plugins, the command line as a table of flags. What the README said in prose is
   here under headings.
3. **`docs/COOKBOOK.md` shows patterns**, nine to start with: approval with rework,
   approval through several ranks, parallel work, escalation after a deadline, records,
   exceptions after the usual way, an overview with links, a list of parts, systems
   that exchange messages. Each is a few lines to copy, its picture, and two remarks on
   why it is written that way; three habits come first (the usual way first, one name
   per step, marked starts and ends).
4. **The documents use the tool on themselves**: the README's example and every
   pattern are ```` ```swimlane ```` blocks, and their pictures are written by `suiren
   markdown` (`npm run examples`), so the text beside a picture is its source.
5. **Tests hold the documents to the code** (`test/docs.test.js`):
   - the option tables name exactly the properties of `LayoutOptions`,
     `RendererOptions`, `ScrollableOptions`, and the Markdown options, read from the
     declarations the package ships;
   - every default that a table gives as a value is passed to `render()`, and the
     drawing must be the one without options;
   - the flags in the guide are those of `suiren --help`;
   - the pictures in the README, the cookbook, and CONTRIBUTING are up to date, and
     `suiren check` finds nothing in any pattern;
   - a link to a heading points to a heading that exists.

**Alternatives considered**:
- Generating the option tables from the code's comments → TSDoc is written for someone
  reading the type, a guide for someone choosing an option; the same sentence serves
  neither. A test that the two agree on names and defaults keeps both honest
- A documentation site (VitePress, Docusaurus) → a build, a host, and dependencies for
  four Markdown files that GitHub already renders, pictures included
- Patterns as sample files in `examples/` → the gallery shows whole processes; a
  pattern is read beside its explanation, and a block in Markdown is exactly that
- Keeping everything in the README behind a table of contents → the first screen is
  what a newcomer reads, and it was a list of features

**Rationale**: The README sells and orients, the guide answers, the cookbook teaches
by example; each is found from the other two. Whatever a document copies from the code
(a name, a default, a flag, a picture) is compared with the code by a test, so the
next thirty changes cannot let it drift.
