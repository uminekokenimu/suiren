# DD-107: Swimlane Blocks Where a Markdown Reader Finds Them

**Status**: Current. Extends DD-032 (Markdown integration) and DD-093 (columns of the
document). Found by a review: the markdown-it and remark plugins drew a block in a quote or in a nested list
item, while `suiren markdown`, `renderMarkdown`, `syncMarkdownImages`, `suiren check`,
and the problems of the VS Code extension skipped it without a word, so CI passed a
broken diagram; and a file that began with a byte order mark lost its first diagram.

**Problem**: The package's own finder (`findSwimlaneBlocks`) took a fence to be a line
that begins with at most three spaces and a fence. CommonMark reads a fence inside the
containers of its line: block quotes and list items, at any depth, whose marks and
indentation stand before it; a quote or a list item also ends a fence that it holds.

**Decision**:

1. **The finder reads containers as CommonMark does** for what matters here: block
   quotes (`>`, one space after it), list items (bullets and ordered markers of up to
   nine digits, the content's column from the marker and the spaces after it; an item
   whose marker stands alone ends at a blank line right after it), a paragraph's lazy
   lines (any block start ends them, a list item of any number among them), fenced code
   (closed by its fence inside its containers, or ended by them), and indented code. A
   fence inside a code block of either kind is no block. HTML blocks are read as
   CommonMark reads them (item 6).
2. **Each block has its `offsets`**: for every line of its source, and for its closing
   fence, the characters of the document's line before it (marks and indentation). A
   column of the source plus its line's offset is a column of the document, for the
   errors of `renderMarkdown` and `syncMarkdownImages`, the places of `suiren check`
   (also its fixes), and the extension's problems and quick fixes.
3. **What cannot be read surely is told, never skipped**: a line that looks like a
   swimlane block (a fence and the word `swimlane`) and that Markdown reads as text (it
   goes on with a paragraph, or a fence of backticks has a backtick in its words), and a
   block in whose indentation a tab stands across the column where its container ends
   (CommonMark splits the tab, and the columns are no longer those of the text), are
   blocks with a `problem` (its message, line, and column) and no source. They are
   errors in the command, the check (exit 1), the sync, and the extension; they take no
   number from the unnamed blocks. `renderMarkdown` leaves such a line as it is (item 7).
4. **Writing keeps the document's structure**: `renderMarkdown` writes a drawing with
   the marks of its block's containers on every line (the fence's own on its first),
   and a blank line after it where the next line follows at once, which an HTML block
   would otherwise take in; `syncMarkdownImages` writes the region of its image link
   with those marks right after the block (no blank line between inside a container,
   where it would end a quote or loosen a list), and reads existing regions inside
   their containers. A block without a closing fence gets no region: every line after
   it in its container is its own, so the link would be part of it; the sync says so
   as an error and draws nothing for it.
5. **A byte order mark** at the start of a document is no part of its first line for
   the finder; the lines keep it, so a document written back keeps it. `.swim` files
   already read it (the parser).

**Consequences**: `SwimlaneBlock` has `offsets` and an optional `problem`. Blocks in
quotes and list items are now drawn, checked, and linked; documents with such blocks
get new image regions at the next `suiren markdown` run. A random sweep
(`markdownBlockProblems` in `test/sweeps.js`) holds the finder to markdown-it on
documents of quotes, list items, lazy lines, and code, and the writing to markdown-it's
reading of the result.

**Addendum (HTML blocks)**:

6. **HTML blocks are read as CommonMark reads them**, its seven kinds with how each
   starts, ends (at its closing text, or at a blank line), and whether it may interrupt
   a paragraph; inside a quote or a list item, and ended by them. A fence inside one is
   no block. Where a reader sees nothing of it (a comment, `<script>`, `<style>`, a
   declaration, a processing instruction, CDATA), it is hidden without a word: a diagram
   commented out is neither checked nor drawn. Where a reader sees its text (`<details>`,
   `<div>`, and other elements before a blank line, `<pre>`), it is told as text. A
   fence after a blank line inside `<details>` is a block, as before. A comment ends at
   its first `-->`, which an arrow of a diagram inside it also is.
7. **The sync's markers**: a marker inside code, or inside an HTML block that began
   before it (a comment), is none; a begin marker with another before the next end has
   no end; and markers with code between them are no region, so replacing a region never
   takes a block away. `renderMarkdown` leaves a line that only looks like a block as it
   is: an error written next to it would change what Markdown reads around it (it would
   start an HTML block that takes the next lines in); the command, the check, the sync,
   and the extension tell it. The sweep against markdown-it has comments, elements, and
   the markers among its lines, and holds that a line that looks like a block is found
   or told exactly where a reader sees it.

**Addendum (a review)**:

8. **Tabs are counted as CommonMark counts them**: to the next stop of 4; a tab that
   stands across the column where a container's marks end, or after a quote's `>`, is
   taken in part, and what is left of it stays in the line (whitespace, at the
   document's columns). A line `>` and a tab inside a quoted block goes on with the quote
   and the block, and a fence after `>` and a tab is a block. Where readers differ (a
   tab right after a `>` that does not open its line, before content: CommonMark counts
   its columns from the line's start, markdown-it in places otherwise), the block is
   told with the message of item 3 instead of being drawn from one reading. A block in
   whose list indentation a tab stands is no longer told: it is read.
9. **The true reason**: a fence after an item numbered other than 1 that follows a
   paragraph is text because such an item cannot interrupt a paragraph, and its message
   says so (English and Japanese).
10. **One region per block, one image per name**: a region named after one block is that
    block's, never taken by another block it follows; of two regions of a block's name,
    the one right after it is its own. Two blocks of one name in a document are refused,
    each naming the other's line, and neither is written; two documents of one folder
    whose blocks would write one image are refused by `suiren markdown` before anything
    is written, naming both places (exit 1, item 12), as DD-115 refuses two drawings of one file.
11. **Tabs after list markers**: a tab after `-`, `*`, `1.`, or `1)` on a
    fence's own line counts to the next stop of 4 and is read, also in a quote. The
    readers differ, and a block is told with the tab message instead of drawn, where a
    line of it (its content or its closing fence) has a tab in the marks or the
    indentation it goes on with (a list item's continuation; a `>` that does not open
    its line), or where a line beside it has a tab or four spaces before a `>`.
12. **A clash of names is a problem of the documents** (a review): two
    documents whose blocks would write one image are refused with exit 1, with and without
    `--check`, not exit 2: no option is wrong. The message names both places and what to
    do (a name of its own for one block, or another folder), in English or Japanese, and a
    line says that nothing was written. DD-115's refusal of two `.swim` inputs drawn to one
    file stays wrong usage (exit 2): there the clash comes from the arguments (the inputs
    and `--out`), which the command's own words can put right; here from the documents.
13. **The clash check everywhere the images are written** (a review): in watch
    mode a change runs `markdown` on all the documents of the command, so a clash is told
    and nothing written while the watching goes on; the check and the writing take an
    image's file from one function (beside its document, as written before), so an
    absolute `--dir` gives no false clash. Item 15 now refuses such a folder.
14. **A block that cannot be drawn keeps its image's name** (a review): the
    result of `syncMarkdownImages` lists in `kept` the image of each block that is not
    drawn (a twin of its name, a diagram with an error, a block not closed; not a block
    that is text to Markdown), and the command's clash check walks `kept` with `images`.
    Its document still links to the image written before, which a block of another
    document of that name would otherwise overwrite while the error is put right.
15. **An absolute `--dir` is wrong usage**: the
    images were written under each document's folder (`x/abs/img/flow.svg`), while the
    run named `/abs/img/flow.svg` and the link led there, to neither file. The command
    now refuses such a folder with exit 2, before anything is read or written, and says
    to write a relative one (`diagrams`, `../img`). A folder that begins with `/` or `\`,
    or with a drive letter and a colon (`C:\img`, `C:/img`, `c:img`), is refused on
    every system, as is what `isAbsolute` says, so a document is refused alike
    everywhere. The library's `imageDir` does not change: its caller writes the files
    and may give a path from the root of its site. Writing to an absolute folder with a
    relative link is a feature of its own, not taken here.
16. **What is left of a tab after `>` before a heading or a break**: a line
    `>`, a tab, and `#` (or `---`, `* * *`) is a heading or a thematic break, since the
    rest of the tab is spaces to CommonMark; the finder tested those lines with the tab
    still in them, read a paragraph, and took the next line (`</pre>`) as a lazy line of
    it, so it drew a fence that markdown-it reads inside an HTML block. Both tests (a
    paragraph's end, a line that is no lazy line) now count the indentation in columns.
    The sweep writes tabs after the marks of its lines of text too: 3 of 30,000 documents
    showed this, none after.
17. **Every marker with its partner, the same on a second run**: where an
    earlier block's new region and a later block's own region (item 10) start at one
    line, the sync applied the insertion first and the rewrite of the region then took
    the new lines away, leaving a stray `<!-- suiren:end -->`; the rewrite now goes first.
    A region rewritten on the document's first line kept the byte order mark on each of
    its lines; it stays on the first alone.
18. **A region outside its block's containers**: a region right after a block that
    stands outside the block's quote or list item (or in one of its own) is written into
    the block's, where the image belongs, when the lines after it stay what they are:
    the blocks, the code, the lines of HTML, and the markers, and every text, heading,
    code, HTML, table, and break in as many quotes and list items. A region also ends
    the containers it stands outside of, so taken into them it would leave them open for
    the lines after it: an indented fence at the top became a block of the item,
    indented code its text, ` text` its second paragraph, and, the other way round, a
    block in the item that a region opened became code. Such a region is rewritten where
    it stands, as one that has the block's name is (it is the block's by its name from
    then on, so a second run changes nothing). The sync reads the lines after the region
    both ways, with the containers that the region leaves open and with the block's, up
    to where both readings are in one state. Keeping what a line is weighs more than
    keeping how deep it stands; where the region's own place keeps no more than the
    block's containers do (the two markers of a region stand in different containers),
    it is written into the block's. Two lists that join, their items as deep as before,
    are no reason to leave it outside. A region of the block's own name is always
    rewritten in the marks of its begin marker, or left alone (item 23). A list item's mark on that line is written once, and the
    other lines go on with the item by its indentation; a quote's mark stands on every
    line. (With the item's mark on every line one item became three, and the numbers of
    the items after it moved.) Refusing the region instead, with a new one in the
    block's containers, left the image of the old name in the document and changed
    documents that were in order. A sweep of its own (`markdownRegionProblems`) holds
    the depths to markdown-it's.
19. **Setext underlines**: a line of `=` or of `-` of any length, at most three spaces
    in, that goes on with a paragraph inside its containers makes the paragraph a
    heading and ends it, so the next line (`</pre>`) may start an HTML block that holds
    a fence. A lazy line is no underline (`> word`, then `===` without the `>`, is still
    the paragraph); lazy lines that look like a table are none, and an underline below
    them is one. A table (the line under its head has a `|`) takes none here: under
    it such a line is a row. Nor does a paragraph that begins with a link reference
    definition, read as CommonMark reads it; read as markdown-it does (item 21), the
    text after the definition is a paragraph of its own and takes one.
20. **A mark behind a tab after a quote's paragraph**: `> x`, then a tab (or four
    spaces) and `>` alone, is a lazy line to CommonMark; markdown-it takes the mark for
    the quote's and ends the paragraph, and after a quote in a quote it does so with any
    block's start (`>>word`, then a tab and `*`). A line that may not interrupt a
    paragraph (`</pre>`) then starts an HTML block for the one reader and not for the
    other. Where a line of a document is read so, the document is read a second time as
    markdown-it reads it, with a mark behind any indentation for the quote's, and as with
    item 21 only a block that both readings have is drawn; one that a single reading has is
    told with the message of item 3. A chain of such marks is so read to its end: after
    `> x`, a tab and `>`, a tab and `> y`, and `</pre>` both have the fence, and it is
    drawn; where the marks hold a script, a fence, or a heading, the one reader has it in
    HTML, and it is told. (Until 2026-12-25 the finder kept what the other reader has open
    beside its own reading, for one mark: of 100,000 random chains 1,252 blocks that both
    have were told, and 1,813 that markdown-it does not have were drawn; now 235 and none.)
    The same holds where a script, a comment, or other HTML is open in the quote, which a
    line that begins with a tab (or four spaces) and `>` ends for CommonMark only.
    The sweep writes underlines and such marks after its lines of text.
21. **Link reference definitions**: markdown-it takes `[a]: /u` away as soon as it has
    read it, so the next line follows no paragraph: a line that is one HTML tag alone
    (`</span>`) starts an HTML block that holds a fence right after it. To CommonMark
    the paragraph stays open until it ends, the tag is its text, and the fence is a
    block. A document with a definition is therefore read both ways, as a whole, and
    only a block that both readings have, with the same source, is drawn; one that a
    single reading has is told, with the reason of the other reading (text in an HTML
    block), or, where that one has it in code or sees nothing of it, with a message that
    names the definition. A marker of the sync that one of them has in code or HTML is
    none. What a definition is follows markdown-it: the label, the target (bare or in
    `<>`), and the title in its three forms, each perhaps on the next line, a label or a
    title over several, in quotes and items and as lazy lines; `[a]:` alone, text after
    the title, or a target it makes no link of (`javascript:`) is text. Two cases are
    read otherwise: a target that ends in a backslash takes no title from the next line
    in markdown-it, and one whose scheme is written with an HTML entity is not seen as
    unsafe. In a paragraph that begins with a definition the CommonMark reading takes no
    underline (item 19), although CommonMark takes one after further text: such blocks,
    which markdown-it has, stay drawn. The sweep writes definitions and near misses
    before its fences.
22. **Blank is spaces and tabs alone**: a line of an ideographic space (U+3000, typed
    easily in Japanese text), a no-break space, or any other such character is text to
    CommonMark and markdown-it: it ends no HTML block and no paragraph, an item that
    holds it is not empty, and a fence with it behind is no closing fence. The finder
    and the sync read indentation and blank lines so everywhere; a region behind such a
    line is not right after its block, and the line stays in the document. Two places
    take any space, as markdown-it does: between the words after a fence (`~~~swimlane`,
    U+3000, and a name), and in an HTML tag. A marker of the sync may have any space
    behind it: the line is an HTML block with it too. The sweeps write such lines.
23. **Nothing outside a region changes, or the region is left alone and told**: a
    region whose begin marker, link, and end marker stand in different containers opens
    and ends lists and quotes that the lines after it stand in; put together, it could
    lose or add a block, turn text into code, or move it into another list. The sync now
    reads its own result: every line outside the regions it writes must be what it was
    (blocks with their sources, code, HTML, markers, and every text, heading, code, HTML,
    table, and break in as many quotes and list items, code and HTML with the spaces
    before them), and a second run on the result
    must write nothing. Where that fails, the edit before the line that changed is taken
    back and the rest read again (after sixteen, all of them), so a document is in order
    after a run or its region is as it was. Such a block has an error at the region's
    begin marker (the lines, what is wrong, and what to do: put the three lines together,
    or delete them; a blank line after the end marker where that is enough), its image is
    not written and is in `kept`, and the command exits with 1, also with `--check`; the
    other blocks get their images. Put as the message says, every such document of 10,000
    random ones is in order. A region taken apart that nothing after it needs so is put
    together, as before.

    A region that holds something else than one link to an SVG is left alone too: a line
    of text between the markers, or another picture, was deleted without a word. (A
    placeholder of one line of text between two markers, which was replaced before, is
    told as well: nothing tells it from a note.) A line of spaces of any kind is no
    such content. A picture that is itself an SVG, alone where the link was, is taken for
    the link. A begin marker without an end is no region: its lines stay, and the block
    gets a new region.

    The check is the package's own reading of the document, held to markdown-it's by the
    sweep (`markdownRegionProblems` with regions taken apart).
24. **Where a table ends**: a table is no paragraph after its second line. Any list item
    ends it (an empty one, one numbered other than 1), and so do four spaces of
    indentation (code), a line of spaces that are no blanks (item 22), and a line outside
    its quote or list item, which is no lazy line. The line after such an end starts
    anew, so a line that is one HTML tag alone starts an HTML block that holds a fence
    right after it; a lone tag right below a row is a row. The finder read all of these
    as lines of a paragraph. Not read so: a table whose first line is a list item's or a
    quote's own (`- a | b`, then `  --|--`) is one *around* the mark for markdown-it,
    which looks for tables first; to GitHub it is a table in the item, which the
    finder follows. A limit, not a task: the two disagree on what the document means,
    and a block after such a table may be drawn that a page made with markdown-it does
    not have. A blank line before the block makes them alike.
25. **A limit: dense mixes of marks**: in 17 of 100,000 dense random documents (seeds
    30,001 to 130,000 of the sweep; 27 before the second reading of item 20 covered whole
    chains, and none new) a block is drawn that markdown-it does not have, or its drawing
    or image stands in another container. They mix marks, tabs, HTML left open, tables,
    and definitions; their causes were not traced one by one. Seeds 1 to 30,000 have none.
26. **Front matter is no Markdown**: where the first line is `---` and a later line is
    `---` or `...` (at column 1, only blanks behind it), the lines up to that one are read
    as blank, so no block in them is drawn, told, or numbered. A document that opens with a
    rule and has a second one is taken for one with front matter, as the common tools take
    it. The plugins see what their host found, and leave a block whose line lies in the
    front matter where they know the document's text.
27. **Names that differ only in case are one image**: items 10 and 12 compare the names
    without case, since a file system may keep one file for `A.svg` and `a.svg`; folder
    names are compared as written. `suiren check` tells the blocks that the sync refuses
    whatever their diagrams say (a twin, no closing fence), with the sync's own messages.

**Note (2026-12-27)**: A tab that stands after the marks and indentation a line of a block goes on with is the
diagram's text, as in a `.swim` file: a tab-indented line of a block at the top or in a list item no longer leaves the
block unread. The refusals of items 8, 11, and 20 stay; inside a container a fence behind such a tab is still told.
A tab or four spaces before a `>` (item 11) counts only for a block in a quote. The error is now at the line of the
cause, not of the fence, and where that line has no tab the message speaks of the spaces.

**Note (2026-12-27)**: The indentation before a quote's `>` (item 11) counts from the text of the list items around the
quote, as both readers count it: a block in a quote of a `10. ` item, of `-   `, or of a nested item is read. Four spaces
beyond that text, or a tab there, are still told, at the line and the mark that make it unsure.

**Note (2026-12-27)**: markdown-it 15.2 reads two things as CommonMark does and its 15.0 does not: a `>` behind a tab or
four spaces is no mark of the quote above it (item 20), and a link reference definition stays in its paragraph until that
ends (item 21). Both versions read documents, so the rule holds between them as it does between markdown-it and
CommonMark: a block that one of them shows and the other does not, or shows with other lines, is told and not drawn
(`test/markdownreaders.test.js` has the shapes, and holds with either version). The sync's check of its own result
(item 23) now holds every line to both readings, where it held it to the second alone: an image region is not taken into
its block's list item or quote where the text below a definition would follow it there for the one reader and not for the
other; it is rewritten where it stands. A definition shows nothing wherever it stands, so its own line does not count.

**Note (2026-12-27)**: A block that is told because the two readings take a line differently has its error at that line,
with what stands on it. Where the first such line was the block's own fence, or one among its lines (the mark of a quote
in a quote behind four spaces), the error stood at the fence and spoke of a tab in a document that had none; it now
names the line and the mark, with the sentence of the spaces. A line down to the block's own counts as the nearest.

**Note (2026-12-27)**: A line below a list item's paragraph that the item does not hold (it is less deep than the item's
text) and that begins a block behind four columns or more is read differently. To CommonMark it is a lazy line of the
paragraph. markdown-it (15.0 and 15.2) measures its indentation from the item's text, so a quote's mark, a fence, a
heading, a break, or HTML there ends the paragraph and the item, and the line and what follows as deep are indented code;
an item's mark does so only in an item of an item that does not hold the line either. The finder drew a block below such
a line that markdown-it does not show: 6 of 200,000 documents of the sweep, each after a closing fence behind spaces, and
3,849 of 100,000 documents made of such lines; none after. The second reading (item 20) now ends the paragraph there, so
the block is told at that line, with the sentence of the spaces or of the tab. Not read so: the head of a table as such a
line with its rule in the item, which markdown-it takes for a table and the finder for the paragraph's text.
