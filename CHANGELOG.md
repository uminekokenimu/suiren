# Changelog

All notable changes to this project will be documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

## [0.4.2] - 2026-12-30

### Changed

- Diagrams with many labelled arrows are laid out faster, and no drawing changes (DD-165).
  Measured with Node.js 22 on four cores: 120 labelled arrows across twenty lanes take 0.7 s
  where they took 1.4 s, 240 take 3 s where they took 23 s, and a decision with 240 labelled
  arrows takes 0.9 s where it took 1.5 s. A name of 130,000 words is laid out in a third of the
  time (in a decision 0.5 s, before 1.6 s). Large diagrams whose time goes into the routing take
  as long as before.

## [0.4.1] - 2026-12-30

### Added

- The playground has a button **Copy for AI**: it copies a guide to the language, to paste into
  an AI assistant with what the diagram should show, and on request the diagram in the editor with
  its error. An answer pasted into the editor leaves its diagram there, without the words around
  it, and undo brings the old text back (DD-158).
- The playground lists under the editor what `suiren check` finds, as you type; a press on a
  finding goes to its line. Its new view **Compare** shows what `suiren diff` gives for two
  versions, pasted or read from files: one drawing, and the changes in words (DD-159).
- The playground has a button **Share link**: it makes a link that holds the diagram itself, its
  text and the options that change the drawing, and whoever opens the link sees the same diagram.
  No server receives or stores it; anyone who has the link can read the diagram. A link may stop
  opening after a later change of the page (DD-160).

### Changed

- The command line writes an output only inside the folder where it is named: for
  `suiren markdown` the folder of the document, for a render the folder of the source or the one
  that `--out` names. An output that a symbolic link leads out of that folder (the image, its
  folder, a link to a link, a link to nothing) is refused with its real target, the run writes
  nothing, and it exits with 2, also under `--check`. Before, the file outside was replaced. A
  link that stays inside the folder is written through as before (DD-161).
- A block of Markdown named like a device of Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1` to
  `COM9`, `LPT1` to `LPT9`, in any case) counts as unnamed, on every system: its image is
  `readme-1.svg` and not `NUL.svg` (DD-162).
- The limits that the guide proposes for text nobody has checked are lower
  (`edges: 150`, `work: 300_000`), with the time measured for the slowest text found.
- The playground draws a diagram that comes by a link within limits: 40 lanes, 300 steps, 300 arrows,
  and 400,000 steps of routing work. A larger one is not drawn at once: its text stands in the editor
  beside a button **Draw it anyway**. A short text in a link could keep the tab of whoever opened it
  busy for a quarter of a minute and more. What is typed or pasted is drawn as before (DD-163).
- VS Code: the diagrams of the Markdown preview are drawn within the same limits, and a larger block
  shows an error and its source. They are drawn in the extension host, where 4 kB of text could hold
  up every extension for a quarter of a minute. A `.swim` file has no such limits (DD-163).
- VS Code: a link in a diagram opens a file only inside the folders that are open; for a file
  anywhere else a message names the path that was not opened. A `.swim` file opened without a folder
  follows no links to files. Web pages and mail addresses open as before (DD-164).

### Fixed

- `suiren markdown --check` and a render no longer read a device or a pipe that stands at an
  output's place: it is refused before it is read (DD-161).
- The check (`suiren check`, `checkDiagram()`, and the warnings of a render) took time by the
  square of a long run of spaces inside a name, and of a long run of dashes: 60,000 spaces took
  seconds. Both now take time that grows with the length; no finding changed.
- VS Code: closing a preview stops its drawing. A diagram that took minutes held up every later
  preview, saved file, and comparison, also after its preview was closed. A drawing that takes more
  than 60 seconds is stopped, and the preview says so (DD-164).
- VS Code: the nonce of the preview's content security policy comes from the cryptographic source of
  the platform (DD-164).

## [0.4.0] - 2026-12-27

### Added

- A second sample workflow, `examples/markdown/check-diagrams.yml`, checks the diagrams of every
  pull request (likely mistakes, and pictures out of date) and needs only the right to read your
  repository.

### Changed

- A long label on an arrow is written on two lines. A label wider than about 120 px breaks where
  names break (a single word stays whole) where its arrow runs as its text does, so it pushes
  two lanes apart by less. Its places are tried along its arrow from the start, with two lines
  and then with one at each place: where two lines have no clear place near the start it keeps
  one line there, rather than move along its line or beside the lanes. Where the first drawing
  of a diagram leaves a label without a clear place and the same drawing with one line for every
  label does better, the diagram is drawn with one line for every label. Drawings with long
  labels change: of 900 test diagrams with a long label on most arrows, 634 get smaller, 259
  keep their size and 7 get larger (six by 1.5 to 4 %, one by 13.5 %) (DD-156).

### Fixed

- A label no longer hides its line on a straight arrow from or to a step with a record beside
  it, and an arrow with a head at both ends gets room for both heads beside its label: 10 px
  for each head (DD-146).
- In the drawing of a difference (`suiren diff`, `renderDiff()`), a removed lane no longer stands
  among the lanes of a step that lies across lanes. Moving it out for one step could put it among
  the lanes of another.
- The fix that `suiren check` offers for an answer written two ways replaces the label alone.
  Behind a full-width arrow (`＜＝＝yes＝＝＞`) it took the "＝" before the label with it, and it
  reached over control characters around the label.
- Next to a control character, the fix of a phase written two ways replaces the name alone and
  leaves a comment behind it, and a line that begins with a control character counts as
  indented, as it is read.
- `suiren check` no longer takes a line without a head typed in full width (`ーーー`) for the arrow
  of a decision without a label. Neither that line nor an arrow with both heads in full width is
  offered the fix that makes a step of the label.
- A swimlane block in a quote inside a list item whose text begins 4 columns in or more (after
  `10.`, after a mark with spaces behind it such as `-   `, or in a list inside a list) is read
  and drawn, as CommonMark and markdown-it show it. It was refused. Four spaces beyond the
  item's text, or a tab there, are still reported, at the line and the mark.
- Where a line right below a list item's text is less deep than that text and begins a quote, a
  fence, a heading, a rule or HTML behind 4 spaces, a swimlane block after it is reported at
  that line instead of drawn: markdown-it shows indented code there.
- `suiren markdown` no longer moves an image link into its block's list item where that changed
  how the text below a link reference definition is read by CommonMark and markdown-it 15.2; the
  link is rewritten where it stands.
- The error of an unread Markdown block names the line and the mark behind 4 spaces; it no longer
  speaks of a tab in a document that has none.

## [0.3.2] - 2026-12-27

### Fixed

- A fork/join bar no longer lies over a step that stands beside it. Where the bar has an arrow
  to or from a step across lanes and another step stands between the two on the bar's row, the
  bar was drawn across that step and struck out its name. It now stays beside the step and
  takes the width of its own lane.
- A diagram in which very many arrows have to pass each other gets more room only in the
  direction that lacks it. It grew in both, and could still end with lines on top of each
  other: one step that sends to fifty, each with a step after it, came out about 24,000 px
  tall and is now about 10,000; sixty lanes, each with an arrow across most of the others,
  came out about 23,500 px wide with eleven pairs of arrows on one line, and are now 12,000
  px wide with none. A drawing without such lines is as it was (DD-154).
- A long word, such as a file name or a path, no longer runs out of the box of a step across
  lanes (`S+W: name`). The box is as wide as its lanes and does not grow with the name, so a
  word wider than the box is broken in it. A word that fits in the box stays whole, and steps
  in one lane are drawn as before (DD-155).
- In the drawing of a difference (`suiren diff`, `renderDiff()`), the band of a group of lanes
  lies over the lanes of the group. A removed lane could end up between them, so that the band
  covered it and left out a lane of its own.
- `limits.work` no longer refuses a diagram of which a complete drawing is there. When the
  work ran out while the arrows were being drawn a second time for a better result, the
  diagram was refused; now the first drawing is returned (DD-073).
- Diagrams with a hundred labels and more on arrows that cross many lanes, or that leave one
  step, are drawn several times faster, with the same result.
- A name with ten thousand blanks in a row no longer takes seconds to draw.
- Very long inputs no longer end in "Maximum call stack size exceeded": a line with 130,000
  arrows and more, a name of as many words, and `suiren ids` on a file with as many steps.
- `group A, B =` with nothing behind the `=` is told that the name of the group is missing.
  The message asked for the aliases of lanes, which are there.
- `link B: = docs.md`, without the name of the step, is refused with "Invalid node reference
  'B:'", as a note is, and no longer with "Invalid syntax".
- `legend --> =`, without the meaning of the arrow, is refused with "Expected the meaning of
  the arrow after '='". The message spoke of a node reference 'legend', and for
  `legend ==> =` of an arrow '='.
- Errors in a diagram write a character that shows nothing as its code: `'fo<U+200B>o'`.
  Nothing was to be seen between the letters, so the message quoted a text that looked right.
- `suiren check` could show a decision's arrow without a label at an arrow in the text of a
  note, where the step on the line below stood further to the right. It shows the arrow itself.
- The findings of `suiren check` and the titles of their fixes write a character that shows
  nothing as its code too: `'Review<U+200B>' and 'Review'`, where both names looked the same.
  A character that is part of what is seen, as in an emoji, stays as written.
- A swimlane block in Markdown is drawn where a line of its text begins with a tab, as in a
  `.swim` file. It was refused for the tab. A tab between two marks of a quote or in the
  indentation of a list item still leaves the block unread, with an error (DD-107).
- The error of a swimlane block that is not read names the line that is the reason; it named
  the line where the block begins. Where that line has 4 spaces or more before a mark such as
  `>`, the message says so, and what helps: 3 spaces at most, or in a list item the block
  outside the quote. It spoke of a tab where there was none (DD-107).
- In a page, the ids of one diagram no longer meet those of a part of another: blocks named
  `a` and `a-title` both had `suiren-a-title`. The later block gets the next free name
  (`a-title-2`) in its ids, from `renderMarkdown()` and both plugins (DD-107).
- A Markdown document with thousands of list marks nested in each other no longer takes
  seconds to read.
- `suiren a.swim -wo a.svg` watches the file. With `-w` written together with another short
  option, the command drew once and ended.
- `suiren README.md` adds to its error that `suiren markdown` draws the diagrams in a Markdown
  file. It said only what is wrong with the document as a diagram.
- Functions that take a text (`parse`, `render`, `locate`, `checkDiagram`, `diffDiagrams`,
  `renderMarkdown`, and the others) refuse anything else with a `RangeError` that names the
  argument: `Argument 'source' must be a text, got 5`. They ended in a `TypeError` such as
  "source.split is not a function".
- `layout()`, `suggestLaneOrder()`, `suggestLaneSwap()`, `renderLayout()`, `scrollableHtml()`,
  and `lineAnchors()`, given incomplete data, throw a `RangeError` that names the field:
  `Argument 'content.lanes' must be a list, got undefined`. They ended in a `TypeError` that
  named nothing of the data (DD-152).
- The guide says what `limits.work` does not count: the placing of the labels on the arrows,
  which can take seconds for some hundred of them. It also says when a long word is broken.
- The reference of the notation says where the check warns about `->` and `→`: before the
  alias of a lane (`S: a -> W: b`). In `S: a -> b` they are part of the name, without a
  warning.

### Changed

- The inside of the tool is arranged into parts that pass fixed forms to one another (DD-137
  to DD-145). Nothing changes from outside: the functions, the options, the commands, and the
  notation are the same, and so are the drawings but for what this section names. The package
  holds more files than before; the entrances to import from are, as before, `suiren`,
  `suiren/interactive`, `suiren/markdown-it`, and `suiren/remark`.
- An arrow to a lane without the name of a step (`S: Receive --> W:`) is an error, "Invalid
  node reference 'W:'". It was drawn as an arrow to a step named `W:` in the lane before.
  Write the step's name after the colon.
- A name of only characters that show nothing, such as a zero-width space, is an error like a
  missing name, for a step, a lane, a phase, and a group. It was drawn as an empty box or an
  empty title. Such characters often come along with copied text: delete them, or write a
  name.
- The same holds for the text of a title, a note, a link, and a line of the legend such as
  `legend --> = Meaning`. A text that shows nothing was taken for one.
- `darkColors` refuses a value that could end its place in the style sheet of the drawing:
  with a quote, a backslash, `;`, `{`, `}`, `<`, `>`, `/*`, a line break, or a `(` or `[` that
  is not closed. Under `theme: "auto"` such a value could add rules to the page or switch off
  those behind it. It is refused under every theme; names, `#rgb`, functions, and variables of
  CSS pass as before (DD-108).
- `layout()`, `suggestLaneOrder()`, and `suggestLaneSwap()` refuse content, made or changed by
  hand, that was drawn wrongly or passed over in silence: a fork/join bar across lanes, a kind
  of line that is not known, an arrow to a step that is not there, a link with another scheme
  than `http`, `https`, or `mailto`. The `RangeError` names the field and what it must be.
  What `parse()` and `unitedDiagram()` give passes, also after a round through JSON (DD-152).
- `renderLayout()` and `scrollableHtml()` refuse a drawing, made or changed by hand, with a
  place or a size that is no finite number, and `lineAnchors()` such a step. The SVG held
  `x="NaN"` and was broken. What `layout()` gives passes, also after a round through JSON
  (DD-152).
- `suiren check` finds two names of one lane that differ only in a blank that one of them
  lacks (`Check order` and `Checkorder`), as the kind `similar-names`, with the fixes of that
  kind. They quietly became two steps. With `--strict`, a text that passed can fail for it
  (DD-068).
- `similar-names` also finds two names that differ only in a Hangul filler (U+3164), which
  shows nothing (DD-068).
- The sample workflow (`examples/markdown/update-diagrams.yml`) renders every Markdown file
  that git tracks. It named `README.md` and `docs/*.md`, and failed in a repository without
  them. If you copied it, take over its new `run:` line.

## [0.3.1] - 2026-12-27

### Fixed

- Two arrows in a row before a list (`S: Order --> --> {`) are now an error of reading,
  "Missing node before or after an arrow" at the second arrow, as they are without the list.
  Before, the text was accepted with an arrow that had no target, and drawing it stopped
  with an internal error.
- A label on a straight arrow between two steps no longer covers nearly all of a short arrow:
  there is a little more room, so that some of the line shows before and after the text.
  Drawings with such a label can be a little wider, or longer where the lanes are horizontal
  (DD-063).

## [0.3.0] - 2026-12-26

### Added

- A statement may go over several lines: a line that ends with an arrow goes on with the
  next line, as if both were one (`S: Receive -->`, below it `W: Ship`). Only comments may
  stand between the two. It was an error before, so no diagram changes its meaning. A
  line that begins with an arrow stays an error, which now says to put the arrow at the
  end of the line above. The VS Code extension completes the lanes and steps at the start
  of such a line (DD-128).
- Ids of steps, for a text that asks for them with a line `ids` before the first step:
  `S@5: Receive` is the id and the name, and `@5` alone is the step anywhere else, so a new
  name is written once and the step stays the same one. Numbers only; never drawn. Names
  stay the usual way to write, and a text without the line means what it meant before.
  `parse` gives the number (`Node.idNumber`), and `locate` the places of ids that stand
  alone (`idMentions`) and of the line (`ids`) (DD-130).
- `suiren ids` turns names into ids and back (`--add`, `--short`, `--long`, `--remove`; `--write`,
  `--check`), also in every block of a Markdown file, and changes nothing but the references.
  An error in one file writes none of the run, as with the other commands (DD-123);
  `writeIds` does so in code (DD-130).
- `suiren diff` takes steps with the same id for the same step: renamed or put into another
  lane, a step is one change with both names, and its arrows are none. In the data such a
  step has the aspect `name` with `oldName`, or `lanes` with one lane each; readers of the data
  meet both only where both texts have ids. Texts without ids give what they gave before
  (DD-130).
- In a text with ids the check notes the steps that have none (`missing-id`, with a fix that
  gives them the next free numbers) and a number on the `ids` line below the highest id in the
  text (`low-ids-line`, with a fix that raises it) (DD-130). `suiren guide` has a part on ids.
- The VS Code extension reads ids of steps: pointing at `@5` shows the step's name, lane, and
  shape; typing `@` offers the ids with their names; Go to Definition leads from an id to the
  name, and Find All References lists the ids too; the preview follows a line that has only
  ids; ids and the `ids` line are colored (DD-130).
- A suggestion for the order of the lanes: `suiren check --lane-swap` notes the one swap of
  two neighbouring lanes that leaves the fewest crossings of arrows (`lane-swap`), with the
  crossings and the lanes passed before and after, and a fix that exchanges the two lanes in
  the text. In code, `checkDiagram(source, { laneSwap: true })` and `suggestLaneSwap()`. suiren
  never reorders lanes by itself, and without the option the check finds what it found
  (DD-132).
- The check warns about the second line of a statement over several lines when it begins in
  the first column (`unindented-line`): a line cut by accident after its arrow would take the
  next statement for its own. A fix indents it by two blanks.
- The check notes a comment after content that holds an arrow (`arrow-in-comment`): of
  `A: Ticket # 42 --> B: Fix` only `Ticket` is drawn, and nothing told why. The note says
  what is not read and how `#` stays in a name (`#42`), with a fix where that gives the
  statement back. A line that is a comment from its start is never noted (DD-084).
- A page that sets suiren beside the swimlanes of Mermaid 13.0.0: one flow in both, what each
  has, when to take which, and how to repeat it ([docs/COMPARISON.md](docs/COMPARISON.md)).
- For readers of Japanese: the README in Japanese ([README.ja.md](README.ja.md)) and a first
  page with the basics of the notation ([docs/ja/GETTING-STARTED.md](docs/ja/GETTING-STARTED.md)).
  The English documents stay the reference.
  Nothing in the tool changes.

### Changed

- The guide states in one table where a swimlane block in Markdown is drawn, left alone, or
  refused, and what to rely on in the output. Nothing in the tool changes.
- Flows that share no arrow are no longer woven into each other in a lane: where their steps
  would stand in turn, the flows are drawn one below the other, within each phase: the one
  that begins higher first, and of two that begin on the same row the one written first. Such
  a drawing can get taller; a step without arrows no longer stands between two steps of a
  flow. Diagrams that are one connected flow, and flows that share no lane, are drawn as
  before (DD-133).
- Lines stand even about the boundary between two lanes: a line that stays in its lane
  runs next to the boundary instead of beside the boxes, and lines that join two lanes
  stand half on each side of it, where that adds no crossing. Labels move with their line. No
  drawing changes its size or its boxes, and it takes hardly any time (DD-129, DD-136).
- The `overview` mode is never larger in area than `document`: where its own layout came
  out larger, as on some small diagrams, it draws the layout of `document`. With a
  `maxWidth` it makes both, so it takes up to twice as long, and a drawing that fits the
  width comes first (DD-126).
- `checkFixes()` gives fixes only for a finding that the check of the same source gives (its
  kind, its place and its steps): for a finding without a line, or one of an earlier text, it
  returns no fix, where it returned one for some kinds before. One call takes one check of the
  source longer; `check --json` is as fast as before.
- The note `repeated-answer` gives its reason in other words: an answer leads one way, so "a
  reader cannot tell these apart". It named the scenarios and the rules, which leave (DD-135).

### Removed

- The policy checks: the command `suiren policy`, the exports `checkPolicy`, `policyText`,
  `readPolicy`, and `PolicyError` with their types, and the two sample rule files
  (`examples/ai/*.policy.json`). suiren turns a text into a drawing and checks that text; rules
  about a process, held against every way through it, are a different job with no known user.
  The notation and every drawing stay as they are (DD-135).
- The scenarios: the command `suiren scenarios` with its flag `--cover`, the exports
  `listScenarios` and `scenarioText` with their types, and **Suiren: Show Scenarios** in the VS
  Code extension. Which courses of events a process has is a question about the process, not
  about its text or its drawing. Every other command stays as it is (DD-135).
- Eleven inner helpers are no longer exported; no document described them (DD-134). What to
  write instead:
  - `getTextWidth`, `getTextUnits`, `getTextEm`, `isFullWidth` (and the type
    `TextMeasureOptions`): a width of a text to plan with takes a few lines. Multiply it by the
    font size for pixels; for `getTextUnits` count 2 and 1 instead of 1 and 0.6. The layout
    itself measures as before.

    ```js
    const FULL = /[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe10-\ufe1f\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{2ffff}]/u;
    const widthInEm = (text) => [...text].reduce((sum, c) => sum + (FULL.test(c) ? 1 : 0.6), 0);
    ```

  - `wrapText`: the lines of a name in a drawing are in the result of `layout` (`lines` of each
    node that wraps); `wrapWidth` sets their width.
  - `escapeXml`: ``text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)``
  - `rowStarts`, `increasingAnchors`, `lineMap`, `positionOfLine`, `lineOfPosition`:
    `lineAnchors` stays, and gives the line of each step and the top of its row in the drawing
    (`rowTop`); an editor's preview goes from line to place between two of them. The types
    `Extent`, `LinePoint`, and `LineMap`, which only these used, go with them.
- The classic look: the flag `--classic` and the palettes `CLASSIC_COLORS` and
  `CLASSIC_DARK_COLORS` (lane bands, yellow decisions, green start and end). The options
  `colors` and `darkColors` give the same drawing; the command line has no flag instead
  (DD-134). In code:

  ```js
  render(source, {
    theme: "auto",
    colors: {
      laneAltFill: "#f6f8fa", headerFill: "#eff2f5", decisionFill: "#fff8c5", terminalFill: "#dafbe1",
      terminalText: "#1f2328", nodeStroke: "#59636e", shadow: "none",
    },
    darkColors: {
      laneAltFill: "#151b23", headerFill: "#212830", nodeFill: "#1b222c", decisionFill: "#2e2715",
      terminalFill: "#13291f", terminalText: "#f0f6fc", nodeStroke: "#9198a1", shadow: "none",
    },
  });
  ```

### Fixed

- `suiren diff` and `diffDiagrams()` no longer call a step across lanes changed when only the
  definitions of its lanes stand in another order (`lanes: S+L → L+S`): it lies across the
  same lanes (DD-104).
- The drawing of a difference (`suiren diff`, `renderDiff()`) shows a removed step across
  lanes as one box also where the new version defines its lanes in another order. It was cut
  into one box for each lane, which could lie on a step that stays (DD-104, DD-124).
- Of two repeated answers of one decision whose second arrows stand on the same line, each gets
  its own fixes from `checkFixes()`, `suiren check --json`, and the quick fixes of VS Code. The
  second got those of the first, which left it as it was (DD-109).
- The findings of `checkDiagram()` of the kind `unlabeled-branch` no longer hold a field `arrow`
  that neither the types nor the documents named. No output of the tool showed it;
  `suiren check --json` is as it was (DD-083).
- The map between the lines of a source and its drawing, which the previews follow, leaves out
  a step whose place is no finite number. One such step could take the places of all others
  out of the map.
- YAML front matter of a Markdown document (from a first line `---` to the next line `---` or
  `...`) is left alone. `suiren markdown` drew a block that stood in it and wrote the image
  link into the front matter; `renderMarkdown()`, `findSwimlaneBlocks()`, `suiren check`, and
  the plugins read it as a block too. A document that opens with a rule `---` and has another
  such line later is read as having front matter, so blocks between the two are left (DD-107).
- `suiren markdown` refuses two blocks of a document whose names differ only in the case of
  their letters (`A` and `a`), and says why. On macOS and Windows both images were usually one
  file, so one diagram silently took the place of the other (DD-107).
- `suiren markdown` refuses the same between two documents that write their images to one
  folder, and names both places and both images (DD-107).
- `suiren check` tells the blocks of a Markdown file that `suiren markdown` refuses: two blocks
  whose images would be one file, and a block without a closing fence. They passed the check
  and stopped the next run of `suiren markdown`; now they are errors, and the check exits with
  1 (DD-107).
- In a page, the source below the error of a broken block stays one code block where a tab
  stands before its fence. `renderMarkdown()` cut backticks off the fence, so the source became
  running text (DD-107).
- In a page every diagram has ids of its own. Two blocks of one name, or an unnamed block
  beside one named like its number (`diagram-1`), had the same ids, so links and labels of the
  second led to the first. A later block of a name gets `NAME-2`, `NAME-3`, ... in its ids,
  from `renderMarkdown()` and both plugins (DD-107).
- The alt text of an image link shows the title as it is written: `a *b* c` lost its
  asterisks. A link whose title has such marks is written anew once, so run `suiren markdown`
  after the update; until then `suiren markdown --check` calls that link out of date (DD-107).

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

[Unreleased]: https://github.com/uminekokenimu/suiren/compare/v0.4.2...HEAD
[0.4.2]: https://github.com/uminekokenimu/suiren/releases/tag/v0.4.2
[0.4.1]: https://github.com/uminekokenimu/suiren/releases/tag/v0.4.1
[0.4.0]: https://github.com/uminekokenimu/suiren/releases/tag/v0.4.0
[0.3.2]: https://github.com/uminekokenimu/suiren/releases/tag/v0.3.2
[0.3.1]: https://github.com/uminekokenimu/suiren/releases/tag/v0.3.1
[0.3.0]: https://github.com/uminekokenimu/suiren/releases/tag/v0.3.0
[0.2.2]: https://github.com/uminekokenimu/suiren/releases/tag/v0.2.2
[0.2.1]: https://github.com/uminekokenimu/suiren/releases/tag/v0.2.1
[0.2.0]: https://github.com/uminekokenimu/suiren/releases/tag/v0.2.0
[0.1.1]: https://github.com/uminekokenimu/suiren/releases/tag/v0.1.1
[0.1.0]: https://github.com/uminekokenimu/suiren/releases/tag/v0.1.0
