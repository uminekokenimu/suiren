# DD-158: A Text for an AI Assistant in the Playground

**Status**: Current (2026-12-30). Extends DD-082 (the guide for language models) and DD-122
(the playground).

**Context**: `docs/llms.txt` is enough for a language model to write a diagram, and
`suiren guide` prints it, but only for someone who has the command. A visitor of the
playground who does not know the grammar had to find the guide, copy the right part of it,
explain how to answer, and cut the diagram out of the answer.

**Decision**:

1. **The clipboard, not a request.** A button **Copy for AI** beside the samples copies one
   text: how to answer, the guide, and "What I want:", after which the person goes on
   writing. With the box **with my diagram** ticked it also holds the editor's text and, where
   the page shows an error, its message. The person pastes it where they like and sees all of it.
   The page still sends nothing and its policy (DD-122) stays as it is; it needs no key, no
   account, and no choice of a service. Where the browser refuses the clipboard, the text
   stands selected in a read-only box.
2. **One source of the text.** `tools/ai-guide.mjs` makes `examples/browser-guide.js` from
   `docs/llms.txt`: its first lines and the sections "A complete diagram" to "Examples",
   chosen by their headings. The sections on commands, ids, and Markdown stay out, since a
   chat runs no commands. The page cannot fetch, so the text is a module. The file is
   generated and committed, like the drawings of the examples; a heading that is missing
   stops the tool, and a test fails when the file is not current. The guide's own tests hold
   its diagrams and its mistakes to the code.
3. **An answer pasted into the editor becomes the text.** An answer is a whole diagram, often
   with words around it. When a pasted text holds a block marked `swimlane` (the first one
   counts), or exactly one fenced block of any mark, its inside replaces the whole text of
   the editor. It goes in as typing does, so the browser's undo brings the old text back, and
   a line above the editor says so. Every other paste is untouched, and so is every paste
   where the browser cannot insert text in this way.

**Alternatives considered**:
- Asking a service from the page → a connection, a key, and a choice of a service, in a page
  whose promise is that nothing leaves it
- A shorter text of its own for the button → a second description of the grammar that drifts
  from the first
- The whole guide → about 40 % more text, on commands that a chat cannot run
- A field of its own for the answer → one more step; the editor is where the diagram belongs
- A question before the text is replaced → undo gives the same safety without a stop
- Setting the editor's value → it empties the browser's undo history

**Consequences**: Text from the clipboard is read only when the person pastes. The insertion
uses `document.execCommand("insertText")`, which standards call obsolete but which is the only
way to change a text field that undo takes back; without it the paste is a plain one. A
Markdown document with one code block in it, pasted into the editor, is taken for an answer too.

**Verification**: `test/playground-ai.test.js` (the module is current and its diagrams are
drawn, the copied text, the pasted answers); `tools/visual-pages.mjs` (the button, the box,
the paste, and undo in Chromium, under the policy); `test/pages.test.js` (the site holds the
modules).
