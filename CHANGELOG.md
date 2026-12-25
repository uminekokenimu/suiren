# Changelog

All notable changes to this project will be documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

## [0.2.2] - 2026-12-26

### Fixed
- The sample workflow (`examples/markdown/update-diagrams.yml`) runs a released version. It ran whatever was on suiren's `main`, with the right to write to your repository: if you copied it, take over its new `run:` line. The documents now tell first how to run a release by the address of its file, which needs no build on your machine and is a smaller download (DD-077).
- The error of a diagram that takes more routing work than `limits.work` allows names the limit you gave, in its message and in `details.max`. It could name a smaller number, down to 0: what was left of the limit when the arrows were routed a second time (DD-073).
- The specification said that Mermaid has no swimlanes. It has a swimlane diagram since its version 11.16; the text now says so, and what that diagram lacks in Mermaid 13.0.0.
- In the screen mode the tag of an arrow whose ends are more than a screen apart no longer lies hidden under a step. Where the places at the arrow's end are taken, the tag goes to the nearest free place around it; it covers a line, a label, or another tag only where nothing nearby is free, and never a step. A tag that had to move away from its arrow's end is joined to it by a thin line (class `suiren-connector-link`). A drawing whose tags all had a free place at their arrows is as it was (DD-049).
- A command that writes files no longer fails where a temporary file of the same name (`.suiren-<process>-<n>.tmp`) is there already, as a killed run can leave it in a container, where process numbers come again. It takes another name and leaves that file alone; before, it failed with a message about the output and removed the file (DD-123).
- `suiren diff` and `diffDiagrams()` name a removed step across lanes, also as the end of a removed arrow, with all its lanes as the old version writes them when the alias of one of its lanes changed too: `S+L: Meet`. It was named by one lane (`S: Meet`, with no `lanes` in the data) or with the new alias (`S+J: Meet`) (DD-104, DD-124).

## [0.2.1] - 2026-12-25

### Fixed
- `suiren scenarios` and `listScenarios()` no longer list courses that stop at a decision in the middle of the flow where loops cross (two ways back into one step from two branches) or where a loop inside another has a step of its own on its way back. Each way back of loops that cross is taken at most once, in any order, until the work leaves them all, and the courses that were missing are listed: `examples/business/incident.swim` has 45 scenarios instead of 105, 68 of which stopped. Other flows have the list they had (DD-088).
- The scroll box of a diagram with a title no longer writes one id twice (the title's own drawing is now `…-heading`). In a page updated in place by ids, as VS Code's Markdown preview is, the title of one diagram could stay above another (DD-081).
- `suiren markdown` and `syncMarkdownImages()` no longer change anything of a document outside its image regions where one was taken apart by hand: its markers and its link in different list items or quotes, or something else than the link between the markers (text there was deleted). Such a region is put together where nothing after it changes, and is otherwise left as it is and told as an error with its lines and what to do; the command then exits with 1, also with `--check` (DD-107).
- A swimlane block in Markdown after several lines that begin with a tab and `>` below a quote is drawn where both kinds of readers have it (it was told as an error), and told where one of them has it inside HTML (it was drawn) (DD-107).
- The same after a line that ends a table (an empty list item, indented code, a line outside its quote or list) and a lone HTML tag, and in a quote with an open script or comment after a `>` behind a tab. A block in a list item numbered other than 1 right below a table is now drawn; it was refused as text (DD-107).
- In VS Code's Markdown preview a diagram without a name keeps its own zoom, and where it was scrolled sideways, when another one is added or removed ahead of it: the one that then stood at its place took them (DD-094).

## [0.2.0] - 2026-12-25

### Added
- A step across lanes: `S+L+C: Name` draws one box over several lanes, for work done together. It is written with all its lanes every time it is named (in the diagram and in the rules of `suiren policy`); the name with only some of them is an error, and the texts of the tool name it with all of them. Its lanes need not stand next to each other: a box stands over each run of its lanes, and two thin lines over a lane in between (`B` in `A+C: Name`) tie them (a new theme colour `spanTie`); the arrows of that lane cross the tie straight, and it leaves them a gap. Arrows to a step of one of its lanes meet it over that lane, and its name wraps at the width of its box. The lane order suggestion, differences, scenarios, policies, checks and the browser helper (`node.lanes`) know it, and the VS Code extension renames and completes it (DD-124).

### Fixed
- A title and a legend stand on the diagram's own fill, so they can be read with the dark theme on a white page (every PNG and PDF) and with the light theme on a dark page (DD-081).
- In VS Code's Markdown preview the diagrams keep their zoom buttons and their zoom when the document is edited; the first edit took them away. They also stay where they were scrolled sideways, and the steps on the cursor's line stay marked (DD-094).
- `suiren markdown` and `syncMarkdownImages()` no longer lose or add a block where an image region, its lines together, stands right after its block but outside the block's list item or quote: written into the item, the region could turn indented code after it into a block or into text, and a second run changed the document again. Where that would happen, the region now stays where it is (DD-107).
- `suiren markdown` and `syncMarkdownImages()` no longer move the text, lists, or HTML after such a region into the block's list item or quote: a region whose lines stand together stays where it is when what follows it would stand in more or fewer lists or quotes otherwise (DD-107).
- An image region that begins on a list item's own line (`- <!-- suiren:begin a -->`) stays one item: `suiren markdown` and `syncMarkdownImages()` wrote the item's mark on each of its three lines, which made three items of it. A document written that way has one item again after the next run (DD-107).
- A swimlane block in Markdown is no longer drawn where readers see text: in an HTML block that starts right after a heading underlined with `===`, `-`, or `--`, and after a quote's text whose next line is a `>` behind a tab. It is told as an error with its place (DD-107).
- The same for a block right after a link reference definition (`[a]: /u`) and a line that is one HTML tag alone (`</span>`): markdown-it reads it inside an HTML block, so it is told instead of drawn; a blank line before the block makes it one (DD-107).
- A line that holds only an ideographic space (U+3000), a no-break space, or the like is text in Markdown, no blank line: a block after `<div>` and such a line is no longer drawn, one after such a line and a lone tag is no longer refused, and `suiren markdown` no longer takes the line away between a block and its image region (DD-107).

## [0.1.1] - 2026-12-13

### Added
- A playground on GitHub Pages, <https://uminekokenimu.github.io/suiren/>: an editor beside the drawing that runs in the browser, with samples in English and Japanese, errors with their line and column, and a layout for narrow screens; its page allows no connection, so nothing typed there leaves the browser (DD-122)

### Changed
- The command line has one rule for its files (DD-123): every input is read and judged before anything is written, a run that fails writes nothing, and what it writes is put in place whole (written under a temporary name, then renamed), images before the documents that link to them; a person's Markdown document is no longer truncated by an interrupted run
- Exit statuses that a script may notice, each old → new:
  - an input that is not there, is a folder, or cannot be read, in every command (render, `markdown`, `check`, `scenarios`, `policy` with its rules file and its diagrams, `diff`): 1 → 2, with a line such as `x.swim: no such file` instead of Node's `ENOENT …`, and without the other inputs' results; `check --json` no longer reports the kind `unreadable`, and `scenarios --json` and `diff --json` print no JSON then
  - an input that is not UTF-8 text (Shift_JIS): 0 with garbled text → 2, naming the file and the line
  - an output that is an input (`suiren a.swim -o a.swim`, by any spelling or link): 0, and the source lost → 2, nothing written
  - an output that cannot be written (`-o doc.md` for several inputs, `markdown --dir img` where `img` is a file, a name too long, a folder as the `--out` of `diff`, no permission): 1 with a stack trace → 2 with one line
  - `suiren markdown a.swim` (not Markdown): 0 → 2
  - `--out` or `--dir` given twice: 0, the last kept → 2; `--check` with `--watch`: watching → 2
- A run with an error in one diagram writes no file at all (exit 1 as before): `suiren a.swim bad.swim` no longer writes `a.svg`, and `suiren markdown a.md b.md` with a broken block in `b.md` (or a document with one broken block) writes no image and no document; it says "Nothing was written." `--check` still names every output that is out of date
- `suiren markdown` names the images of unnamed blocks without a dash first: `手順.md` gives `diagram-1.svg` (was `--1.svg`), `-v2.md` gives `v2-1.svg`; run it once to move the links, and remove the old images
- `.markdown` files are Markdown for `markdown`, `check`, `scenarios`, and `policy`, as `.md` files are

### Fixed
- A word that is no command (`suiren rendr a.swim`) says that the file is not there and names the commands, and writes nothing
- No stack trace for anything a person can cause; the messages about the files of a run follow `--locale ja`

## [0.1.0] - 2026-12-12

### Added
- A text language for swimlane diagrams (`.swim`): lanes and groups of lanes, steps of many shapes (starts, ends, decisions, parallel bars, data stores, documents), labeled arrows, phases, notes, marks, step numbers, links, and a title; Japanese text and syntax typed with a Japanese input method are read as written
- `render()` draws a diagram as one SVG string, with orthogonal arrows routed around the steps, light, dark, and automatic themes, a classic colored look, and optional hover highlighting and path tracing (`interactive`)
- Layout modes for where a diagram is read: `document`, `screen`, and `overview`; vertical or horizontal lanes; a suggested lane order (`suggestLaneOrder()`); `limits` for drawing text that nobody has checked
- The command line `suiren`: renders files or standard input, and has the commands `check` (likely mistakes, with fixes as JSON), `scenarios` (every way through a diagram), `policy` (rules kept beside the diagrams), `diff` (what changed between two versions, as one drawing), `markdown` (```swimlane blocks in Markdown to SVG files and image links, with `--check` for CI), and `guide` (the guide to writing diagrams, for language models and people); `--watch` runs again on every change
- The same in code: `checkDiagram()` and `checkFixes()`, `listScenarios()`, `checkPolicy()`, `diffDiagrams()` and `renderDiff()`, `parse()`, `layout()`, and `locate()` for editors
- Markdown: `renderMarkdown()` draws ```swimlane blocks inline, `syncMarkdownImages()` keeps SVG files and image links in step with the blocks between `<!-- suiren:begin NAME -->` and `<!-- suiren:end -->`, and the plugins `suiren/markdown-it` (`markdownItSuiren`) and `suiren/remark` (`remarkSuiren`) draw the blocks of a document
- In the browser: `renderScrollable()`, a scroll box that keeps the lane names in view, and `suiren/interactive` (`attachInteractions()`), clicks and keyboard navigation over the steps
- A VS Code extension: highlighting of `.swim` files, a live preview with zoom, problems and quick fixes, completion and rename, scenarios and the changes since the last commit, export to SVG and PNG, and diagrams in the Markdown preview
- Messages, the generated text, and the VS Code extension in English and Japanese
- Accessibility: a title, a summary, and a description of every step for screen readers, keyboard navigation, emphasis without color, and the system's colors for a reader with forced colors
- A guide for language models (`docs/llms.txt`), a user guide, and a cookbook of patterns with their pictures
- No runtime dependencies; the same code runs in Node.js 22 and later and in the browser

[Unreleased]: https://github.com/uminekokenimu/suiren/compare/v0.2.2...HEAD
[0.2.2]: https://github.com/uminekokenimu/suiren/releases/tag/v0.2.2
[0.2.1]: https://github.com/uminekokenimu/suiren/releases/tag/v0.2.1
[0.2.0]: https://github.com/uminekokenimu/suiren/releases/tag/v0.2.0
[0.1.1]: https://github.com/uminekokenimu/suiren/releases/tag/v0.1.1
[0.1.0]: https://github.com/uminekokenimu/suiren/releases/tag/v0.1.0
