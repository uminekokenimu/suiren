# DD-093: Columns of the Document in the Markdown Plugins

**Status**: Current. Closes the point that DD-087 left open. The plugins were examined first, and the
smaller change that leaves no wrong position was made, without a new runtime
dependency or `fs` and `document` in the core.

**Problem**: DD-086 and DD-087 gave `suiren check`, `suiren markdown`,
`syncMarkdownImages`, and `renderMarkdown` the columns of the file in an indented
block. The plugins did not. Measured in real markdown-it on a block under a list item
(`  ```swimlane`, its lines indented by two) and a block in a quote (`> `), with an
undefined lane on the block's third line:

| | Line | Column | Where the reader sees it |
|---|------|--------|--------------------------|
| `suiren/markdown-it` | 7 and 12: of the file | 10 and 10: of the block | `onError`, and the message `(line 7, column 10)` above the block |
| `suiren/remark` | of the file | of the block | `onError`, the file's warning (`file.message`), and the same message |

The line counted from the fence's line in the document, and the column in the block's
source, which lacks the indentation and the marks of the list item or the quote: a
position that points at no place of the file (`Q` stood in column 12). So the column
had to be fixed; saying in the guide that both count within the block was not true.

**Decision**: the plugins give the column of the document when they have the
document's text:

- `suiren/markdown-it` adds a core rule (`suiren_source`) that keeps each document's
  source, by the token list markdown-it renders from it (a `WeakMap`), so the fence
  rule finds it with the token's `map`. `MarkdownItLike` gains an optional `core`, so
  an object that has only the renderer still works, with the block's columns.
- `suiren/remark` reads the file's text from `file.value` (a string, or bytes read as
  UTF-8 with `TextDecoder`), which unified's `process` sets; `VFileLike` gains an
  optional `value`. Without it, the block's columns.
- The column is mapped as for `renderMarkdown`, now by one rule for all: a line of the
  block lost what stands before it on its line in the document, so the column gets
  back the difference of their lengths. Where the block's line is not the end of the
  document's line (a tab that a parser read as spaces) or not there at all, the error
  has no column rather than a wrong one (remark's file warning then says column 1, as
  for every error without one). For `renderMarkdown` and `syncMarkdownImages` the rule
  gives what DD-086's did.
- `renderSwimlaneHtml`, the public function given only a block's source, keeps the
  column of that source, as documented. The plugins call an internal twin
  (`swimlaneHtml` in `markdown.ts`, not exported by the package) that takes the
  document's text; no option of the public API is added (DD-087 thought one would be
  needed).

**What the tests hold**:
- `test/plugins.test.js`: in real markdown-it, errors in a block of a list item and of
  a quote (with a line indented inside the block) have the line and the column of the
  document, in `onError` and in the message shown; without markdown-it's core, the
  column of the block; a token without `map` is not looked up. In remark, the same
  places for a tree as remark-parse makes it, with the file's text as a string and as
  bytes, in `onError`, the file's warning, and the message; no column where the
  block's line is not the end of the document's (a tab) or the block lies past the
  document's end; a node without a position is not looked up.
- `test/markdown.test.js`: the columns of `syncMarkdownImages` and `renderMarkdown`,
  unchanged by the new rule.
- `test/types/consumer.mts`: vfile's `value` in the copy of its type, so `VFileLike`
  stays assignable.

**Alternatives considered**:
- Saying in the guide that the column counts within the block → the line counts in the
  file, so the pair named no place.
- A public option of `renderSwimlaneHtml` for the document → more API for what only the
  plugins need.
- Computing the offset from the fence's indentation → the marks of a list item or a
  quote, and lazy lines of a quote, differ from line to line; only the document's text
  says what each line lost.
- Dropping the column in the plugins → a position with less in it than the other entry
  points give, where the text is at hand.

**Verification**: changes made on purpose to the built code, each run against the
tests: the core rule not registered, the remark text not passed, bytes not decoded,
the check that the block's line ends the document's line taken out, the column not
moved, the guard of a line past the document's end taken out, the guards of a token
without `map` and a node without a position taken out: each made a new test fail, and
the tests passed once the code was restored. A guard against a block line that does
not exist could not be told from its absence (an error never names a line past its
source) and was removed.
