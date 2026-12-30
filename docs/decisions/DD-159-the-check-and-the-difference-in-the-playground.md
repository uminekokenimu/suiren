# DD-159: The Check and the Difference in the Playground

**Status**: Current (2026-12-30). Extends DD-047 (the check), DD-090 (the difference of two
versions), and DD-122 (the playground).

**Context**: `suiren check` finds likely mistakes that still draw, and `suiren diff` draws
what changed between two versions. Both were to be seen only by someone who had installed the
command. The library that the playground loads holds both already.

**Decision**:

1. **The check as you type, in the words of the command.** Under the editor stands one line,
   "Check: nothing found" or how many warnings and notes there are, and below it the lines that
   `suiren check` prints, without the file's name. One wording means that what a reader learns
   on the page holds at a terminal and in a workflow, and that a test can compare the two. A
   press on a finding puts the cursor at its line and column and selects from there to the end of the
   line (the whole line where nothing follows). While the text cannot be drawn, the error box
   speaks alone. Screen readers are told the count when the typing has rested for about a second,
   and only when it is another one.
2. **A switch, "Draw" and "Compare".** Two radio buttons, which bring their names and keys with
   them. "Compare" has two boxes, "Before" and "After", filled by pasting, from a file that is
   read in the page, or with a sample. Each view keeps its texts and its last good drawing;
   "After" takes the editor's text the first time. The options of a drawing and the buttons to save
   and print it serve both views. A box still empty is no error; a text that cannot be read is
   told at its own box, and where both cannot, at both.
3. **The difference in the drawing and in words.** The drawing shows where a change is, the
   words name every one with its place in the text, and also the changes that are not drawn
   (the title, phases, the alias of a lane). The command gives both, so the page does.
4. **One source of the sample.** `tools/sample-pair.mjs` makes `examples/browser-pair.js` from
   the two files of `examples/diff/`, which the guide shows as well. The page cannot fetch, so
   they reach it as a module, as the guide for a chat does (DD-158); a test fails when the module
   is not current.
5. **No second implementation.** `examples/browser-check.js` calls the library and arranges
   what it gives, without a DOM, so that Node.js tests it. The page's policy is unchanged.

**Alternatives considered**:
- Findings in words of the page's own → a second wording that drifts from the command's
- Selecting the whole line at all times → a text field has one selection, and its cursor would
  then stand at an end of the line and not at the column
- Marks in the text under the findings → a text field cannot show them; an editor component
  would be a dependency
- Tabs in place of radio buttons → roles and keys to write by hand, for the same two choices
- The two versions drawn side by side → the eye has to find the changes; one drawing marks them

**Left out**: the fixes of a finding (`checkFixes`), the search for a better order of two lanes
(`lane-swap`, which takes trial drawings), findings and words in Japanese, a press on a line of
"What changed", and the lane names that stay in sight while a long difference scrolls.

**Verification**: `test/playground-check.test.js` (the lines of the check, the drawing and the
words of the difference against the commands' output, the box of a text that cannot be read, the
module of the pair); `tools/visual-pages.mjs` (both in Chromium, under the policy);
`test/pages.test.js` (the site holds the modules).
