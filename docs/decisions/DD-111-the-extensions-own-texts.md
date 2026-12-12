# DD-111: The VS Code Extension's Own Texts in Japanese

**Status**: Current. Follows DD-106, which made the
diagram's messages follow VS Code's display language.

**Problem**: the extension showed the diagram's messages in Japanese, but what it says
itself stayed English: the titles of its commands, the descriptions of its settings,
and its notices at run time (`Suiren: cannot compare …`, save, rename, the titles of
its panels and dialogs, the details of completion). A Japanese user saw a half-translated
extension.

**Decision**:

- **The manifest** uses VS Code's own means: every text a person reads in
  `vscode/package.json` (the name and description of the extension, the titles of the
  commands, the title of the settings, the descriptions of the settings and of their
  values) is a `%key%`, with its English in `package.nls.json` and its Japanese in
  `package.nls.ja.json`. Names stay as they are: the category `Suiren`, the language's
  aliases, the commands' ids. `test/vscode.test.js` holds the three files together:
  every key the manifest names is in both files of words, neither has a key it does
  not name, no reader's text of the manifest is left without a key, every Japanese text
  differs from its English and is Japanese, and `.vscodeignore` leaves both files in
  the package.
- **The notices at run time** are in one table per language in `vscode/swim.mjs`, as
  the words of the zoom buttons already were (`BAR_WORDS`, `zoom.js`): `EN_WORDS` and
  `JA_WORDS`, the latter typed as the former (`@type {typeof EN_WORDS}`, checked by
  `test/typecheck.test.js`), so a text cannot be in one language alone; `wordsOf(locale)`
  gives one. The extension chooses it by the display language it already reads for the
  generated text (`settings().locale`). `test/swim.test.js` compares the two tables'
  shapes and checks that each Japanese text is Japanese.
- **The words** are those the package's Japanese already uses (ステップ, レーン, 分岐,
  フェーズ, 前回のコミット), and the names of commands follow VS Code's own Japanese:
  「プレビューを開く」, 「プレビューを横に表示」, 「拡大」, 「縮小」, 「ズームのリセット」;
  a preview is titled 「プレビュー flow.swim」 as VS Code's Markdown preview is.

**What stays English**: the command category `Suiren` and the language's name
(names), the log line about a missing render worker (for a developer, in the
extension host's log), and the reasons that VS Code's Git or the file system give in
their own words inside a notice.

**Limits**: VS Code reads `package.nls.*.json` only when the extension is installed from
a package; the tests read the files but cannot show VS Code using them. It is tried
by installing the `.vsix` in a VS Code whose display language is Japanese.

The words of the extension follow the glossary and the marks of DD-120.
