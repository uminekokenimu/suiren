# DD-112: The Outline While a Line Is Unfinished, and Navigation in VS Code

**Status**: Current.

**Question**: The outline of a `.swim` file (DD-053) went empty whenever a line did not
parse, which is every time an arrow is half typed; its steps were ranged from their lane's
alias, so choosing `Ship` in the outline selected `A: Sh`; and the extension had no go to
definition or find all references, though the rename (DD-070) already finds every place a
step or a lane is written. What should the outline show while
the text does not parse, and what should the two navigations find?

**Findings**:
- Two ways keep an outline while typing: **the last outline that parsed**, or **what can be
  read now**: the text without the lines that stop the parse. Completion already reads the
  text the second way (`knownAround`: a line with an error of its own is made empty, a list
  being written is closed, at most a dozen times). The last good outline needs state per
  document and goes stale: a lane added or a step renamed on a line that parses does not
  show until the whole file parses again, and its line numbers drift as lines are inserted
  above, so choosing an entry jumps to the wrong line. Reading around the broken lines needs
  no state, keeps every line at its number, and shows what was just written on the lines
  that are already whole.
- An empty line in place of a broken one can make other lines fail (a lane's definition
  half typed leaves its steps without a lane); those are left out in turn, within the dozen.
- VS Code's `DocumentSymbol` has a `range` (the whole of what the symbol is, used for the
  breadcrumbs and to follow the cursor) and a `selectionRange` (what is selected when it is
  chosen). `locate()` gives each mention's name (`nameColumn`..`nameEndColumn`), and the
  first mention of each step is the place in `nodes`.
- The rename's `namedAt` finds a step by its lane and name and a lane by its alias, with
  every span where it is written (arrows, carried-over steps, `note`, `mark`, `link`, lane
  definitions, `group` lines), in `.swim` files and in the swimlane blocks of Markdown
  files, with the document's columns there (DD-107).

**Decision**:
1. **The outline lists what can be read**: the lines that stop the parse are left out,
   as completion leaves them out (one function, `readable` in `vscode/swim.mjs`, used by
   both). It is empty only when more than a dozen lines would have to go, or none is left
   that parses.
2. **Ranges**: a step's `range` is the statement where it is first written (the line
   without its comment and outer spaces), its `selectionRange` its name there; a lane's
   `range` is its definition line, its `selectionRange` its alias.
3. **Go to definition** (F12) leads from any mention of a step to its name where it is first
   written, and from a lane's alias anywhere to the alias in its definition. **Find all
   references** (Shift+F12) lists every place the rename would change, in the order of the
   text, the definition included unless VS Code asks without it. Both are for `.swim` files
   and the swimlane blocks of Markdown files (as the rename), and both read a diagram that
   does not parse as the outline does; on a line that is left out they find nothing.
4. Nothing new that a user reads; no new command or setting. Not done: highlighting of the
   other mentions under the cursor (a `DocumentHighlightProvider` on the same data), phases
   as parents in the outline, and an outline of the blocks of a Markdown file.

**Consequences**:
- Tested with the fake `vscode` (`registerDefinitionProvider`, `registerReferenceProvider`,
  and `Location` added to `test/fake-vscode.js`) and on `vscode/swim.mjs` directly
  (`outline`, `definitionAt`, `referencesAt`); VS Code itself does not run in these checks.
