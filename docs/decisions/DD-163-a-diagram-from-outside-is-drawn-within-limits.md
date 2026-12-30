# DD-163: A Diagram From Outside Is Drawn Within Limits

**Status**: Current (2026-12-30). Extends DD-160 (a link that holds the diagram) and DD-052 (the blocks
of VS Code's Markdown preview) with the limits of DD-073.

**Context**: Two places drew a text that their reader had not written, at once and without `limits`:
the playground, when its address holds a link, and the extension for VS Code, for every
```` ```swimlane ```` block of a Markdown file in the preview. The time of a drawing does not follow the
length of its text. Arrows between a few hundred steps of eight lanes, in no order, take 14 s as 200
lines (4 kB) and 45 s as 400 (8 kB). In the playground the tab of whoever opened the link is busy for
that time: the 64 KiB that a link may unpack bound the text, not the work. In VS Code the blocks are
drawn in the extension host, which all extensions of a window share, and nothing there can stop a
drawing.

**Decision**:

1. **The limits** are `{ lanes: 40, nodes: 300, edges: 300, work: 400_000 }`, in both places:
   `LINK_LIMITS` in `examples/browser-share.js` and `MARKDOWN_LIMITS` in `vscode/swim.mjs`. The page and
   the extension are built apart, so each has its constant, and a test keeps the two alike. Measured:
   - Every sample of the page and every example of the repository but one gives, within the limits,
     the drawing that it gives without them, with each option that a link carries. The largest of them
     has 10 lanes, 147 steps, and 267 arrows; all but that one stay under 170,000 steps of work.
   - `examples/large/machine.swim` (15 lanes, 1110 steps, 2121 arrows, 25 million steps of work) takes
     18 s by itself. No limits admit it and refuse the texts above, so it is over them.
   - A text over the work is refused after 0.2 to 0.4 s, in Node.js and in Chromium; one over a count
     at once.
2. **The playground.** The text of a link is drawn within the limits for as long as it stands in the
   editor as it came. Over them nothing is drawn: the page says so where it speaks about links, the
   text is in the editor, the link stays in the address, and a button **Draw it anyway** draws it
   without limits, by the reader's own decision. A change of the text by the reader, or a sample,
   ends the limits as well: what a reader types or pastes is drawn as before. A text that was not
   drawn is not carried into **Compare**. Nothing else about a link changes (DD-160).
3. **The Markdown preview of VS Code.** The plug-in gets the limits together with the settings. A
   block over them shows the error and its source, as a block with any other error does. The preview
   of a `.swim` file is drawn on a worker thread and has no limits; DD-164 stops there what takes too
   long.

**Consequences**: A link of a diagram over the limits, such as the 1000-part sample, opens with its
text and a button, not with a drawing. A block over the limits cannot be drawn in VS Code's Markdown
preview; as a `.swim` file it can. Within the limits the slowest text found takes 1 to 2 s: 300 arrows
that each carry a text, since placing the texts is not counted in `work` (DD-073). The limits hold for
each diagram, so a Markdown file with many such blocks takes their sum.

**Alternatives considered**:
- *Drawing the page's diagrams in a worker that can be stopped.* It would answer a long drawing of any
  origin, and it changes how every drawing of the page is made and what the site holds. Not needed to
  keep a link from holding up its reader.
- *Limits for whatever the playground draws.* What a reader types is the reader's own; large diagrams
  that draw today would be refused.
- *A question before any link is drawn.* One more press for every link, against a rare one.
- *A setting for the limits of the Markdown preview.* A folder can carry settings, so a folder from
  outside could lift its own bound. None until somebody needs one.
- *Limits that admit the 1000-part sample.* They admit 18 s and more.

**Verification**:
- `test/pages.test.js`: every sample and every example under `examples/` is drawn within the limits as
  without them, with each option of a link, all but the 1000-part sample; texts of 200, 400, and 2200
  arrows in no order are refused; the site holds the button.
- `tools/visual-pages.mjs`, with the links in each engine: a link of 2200 such arrows is answered within
  two seconds, not drawn, with its text in the editor and the link in the address; a lighter one is
  drawn at a press on the button, and then follows the options like a text that was typed.
- `test/vscode.test.js`: blocks of 200 and of 2200 arrows show the error and the source, the block
  after them is drawn, and the two sets of limits are alike.
