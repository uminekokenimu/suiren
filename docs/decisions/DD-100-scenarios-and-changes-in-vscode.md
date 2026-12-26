# DD-100: Scenarios and the Changes Since the Last Commit in VS Code

**Status**: Current for the changes since the last commit (item 2). **Show Scenarios** (item 1)
was removed in 0.3.0 (DD-135).

**Question**: The command line already lists the scenarios of a diagram (DD-088), checks
rules beside it (DD-089), and draws the difference between two versions (DD-090); the VS Code
extension offers none of them. Which of them belong in the
extension, how are they shown, and how does the extension reach the last committed version of
a file?

**Findings**:
- **Where the extension runs.** `vscode/package.json` has a `main` and no `browser` entry, no
  `extensionKind`: it is a workspace extension that runs in a Node.js extension host, on the
  desktop or on the remote side (SSH, WSL, containers, Codespaces), never in VS Code for the
  web. It already starts a `worker_threads` worker (DD-070). A child process running `git`
  would therefore work, but it would ignore VS Code's own Git settings (`git.path`, a
  disabled Git) and the repositories VS Code has found.
- **VS Code's Git extension** (`vscode.git`, built in) exports an API (version 1):
  `getAPI(1).getRepository(uri)` finds the repository of a file, and
  `repository.show("HEAD", fsPath)` gives the file's text in HEAD, decoded as the editor
  decodes the file; it fails for a file that is not in HEAD (new, or a repository without
  commits). The API is `uninitialized` until Git has looked for the repositories, which it
  announces with `onDidChangeState`. Git runs where the extension runs, so this works on
  the desktop and on every remote. The extension does not depend on `vscode.git` in its
  manifest: that would start Git with every `.swim` file; it asks for it only when the
  command runs.
- **How the extension shows things.** Diagrams go to webview panels; problems to the
  Problems view; nothing goes to an output channel (none exists). `suiren scenarios` prints
  text a reader searches, copies into a test plan, and keeps beside the diagram while
  editing, so it is a document, not a log: an output channel mixes runs, cannot be put
  beside the editor as a tab, and is not read again when the file changes.
- **Policy** needs a rules file beside the diagram and a setting or a convention that names
  it (`flow.policy.json` beside `flow.swim`, as the AI samples have), and its results would
  be problems of the diagram. That is a decision of its own and was not part of this task.

**Decision**:
1. **Suiren: Show Scenarios** (`suiren.showScenarios`) opens a read-only document beside
   the editor, from a `TextDocumentContentProvider` of the scheme `suiren-scenarios` (its
   path the file's with " (scenarios)", its query the file's URI, so a tab restored after a
   reload finds its file). Its text is what `suiren scenarios file.swim` prints, the
   covering set included, with the file's name in front; an error is placed as the command
   line places it (`flow.swim:2:1: …`). The words are Japanese when VS Code's display
   language is, else English (the language of the screen-reader text, DD-053). The list is
   made on the render worker and is read again when the file is edited (after the delay of
   the problems), and when the command runs again.
2. **Suiren: Show Changes Since the Last Commit** (`suiren.compareWithHead`) reads the
   file's version in HEAD through VS Code's Git API and shows a webview panel beside the
   editor, "Changes in flow.swim": the changes in words as `suiren diff` writes them on
   standard error (places named `HEAD:10:24` and `flow.swim:11:1`), above the drawing of
   the union (`renderDiff`) with the preview's theme, mode, and language, the file's name
   as the title. The text in the editor is compared, unsaved edits and all. The page runs
   no script (its content security policy allows inline styles only; the drawing has no
   interaction) and puts the drawing on its own background, so its title and legend are
   legible whatever VS Code's colors. Running the command again draws the same panel
   again; it does not follow the edits, since each comparison asks Git.
3. **Plain messages** where there is no last version: no Git extension or Git turned off,
   a file outside the repositories VS Code has open, a file never saved, a file not in
   HEAD (new, or no commits). A version that does not parse is an error message naming the
   version, line, and column. While Git is still looking for repositories the command
   waits for it, at most 10 s.
4. Both commands are in the editor's title menu (`suiren@3`, `suiren@4`) and the command
   palette for a `.swim` editor or its preview. The npm package is unchanged: the work is
   in `vscode/swim.mjs` (`scenariosOf`, `changesOf`, `changesPage`, and two kinds of jobs
   for `draw`) and `vscode/extension.cjs`.

**Consequences**:
- Tested with the fake `vscode` (a content provider, `EventEmitter`, `Uri.from`, and other
  extensions added to `test/fake-vscode.js`, with a fake Git API) and, for the page of
  changes, in Chromium by the visual check (`tools/visual-changes.mjs`: the page under its
  policy, the colors and marks, the words wrapped in a narrow panel, the drawing scrolling
  in its box). VS Code itself does not run in these checks.
- Not done: policy (above); the scenarios and the changes of the ```` ```swimlane ````
  blocks of a Markdown file; a comparison with another revision than HEAD (the Git API's
  `show` takes any ref, so a quick pick of commits could come later); the changes
  following the edits live.
