# DD-059: Well-Formed SVG Whatever the Text Is

**Status**: Current.

**Problem** (DD-058, finding 1): an SVG file is XML, and a browser shows nothing of a
file that is not well-formed. Two kinds of text broke it: `--` in a lane or step name,
because names are also written into comments (`<!-- Lane: Sales -- East -->`), and
characters XML does not allow at all (a vertical tab that comes along with text pasted
from a slide, NUL, U+FFFE). Inline in HTML both are forgiven, so only files and images
failed: the main use on GitHub.

**Decision**:
1. **Comments never contain `--`**: text written into a comment has a space put between
   two hyphens (`commentText()` in `helpers.ts`). The name itself is drawn as written.
2. **`escapeXml()` leaves out what XML forbids** (C0 controls other than tab, line feed,
   and carriage return; U+FFFE and U+FFFF) and turns half a surrogate pair into U+FFFD.
   Everything the renderer writes passes through it: names, labels, legends, titles,
   descriptions, option values.
3. **The parser reads control characters as spaces**: the C0 controls other than tab,
   DEL, the C1 controls, and the line and paragraph separators U+2028 and U+2029 (which
   also ended every pattern's match, so the error named a line the author could not
   see broken). One character becomes one space, so columns stay right, and
   `Check<VT>stock` is the same step as `Check stock`.
4. **Names with `--`** keep working where they worked: the parser takes them where no
   arrow end follows on the line. [DSL.md](../DSL.md) now says what happens instead of
   "cannot contain"; a warning for such names belongs to the check.

Tests: `xmlProblems` (`test/invariants.js`) also reports characters XML does not allow;
names with `--` in both lane orientations and every shape; every forbidden character in
names, labels, legends, and options. Each was seen failing with its fix taken out.

**Alternatives considered**:
- Leaving the names out of the comments → the comments make the SVG readable and its
  diffs clear, and every sample would change
- A numeric reference for a control character (`&#11;`) → XML 1.0 forbids these
  characters as references too
- A parse error for a control character → the author cannot see it, so there is
  nothing to correct by hand; a space is what the character stood for
- A parse error for a name with `--` → diagrams that draw correctly today (inline in
  HTML, in the previews) would stop drawing

**Rationale**: The output must be a valid file for any input that parses. Making the
two writers safe (`escapeXml`, `commentText`) covers every place text is written, now
and later, and the parser's reading of control characters removes them where they
enter, with the meaning they had where they came from.
