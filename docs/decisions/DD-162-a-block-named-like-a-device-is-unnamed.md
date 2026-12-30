# DD-162: A Block Named Like a Device Is Unnamed

**Status**: Current (2026-12-30). Extends DD-107 (the names of the images of a
document).

**Context**: The word after `swimlane` on a fence names the image file: `swimlane order`
gives `diagrams/order.svg`. A word with other characters than Latin letters, digits, `_`,
and `-` counts as no name, and the block is named as an unnamed one (`readme-1`). The
words `CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9`, and `LPT1` to `LPT9` passed that
rule, in any case. Windows keeps them for devices, with or without an extension: a file
`NUL.svg` cannot be made there, or is the device, depending on the version. A document
written on another system then could not be drawn on Windows, or drew into nothing.

**Decision**: Such a word counts as no name, like any other word that cannot name the
file. The block takes the name of an unnamed block, on every system, so that a document
gives the same files everywhere. The rule is in the one pattern for a name
(`NAME_PATTERN` of `src/markdown.ts`), which the image sync, `renderMarkdown()`, and
both plugins share: the ids in a page stay the same whichever of them draws it. Only
the whole word counts: `console`, `com10`, and `nul-1` are names.

**Alternatives**: *An error.* A word that is no name is never an error elsewhere (`a.b`,
`../x`), and the document still draws. *Only on Windows.* The same document would give
other files on other systems, and its links would differ.

**Consequences**: A document that named a block `con` or `aux` gets another image name
on the next run (`readme-1.svg`), and the old image file stays until it is removed. A
name prefix (`namePrefix`, or the document's own file name) is not looked at: `con.md`
gives `con-1.svg`, which is no device.

**Verification**: `test/outputs.test.js`: the device names in several cases and the
ordinary names beside them, in `syncMarkdownImages()` and on the command line.
