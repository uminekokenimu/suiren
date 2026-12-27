# DD-106: Findings, Errors, and Problems of Rules in Japanese

**Status**: Current. Found by a review.

**Question**: with `--locale ja` the scenarios, the results of a policy, the summary of a
difference, and the text for screen readers were Japanese, but the messages a Japanese
user reads most were not: the findings of `suiren check` and the titles of their fixes,
the parse errors with their hints, the problems of a rules file, and the command line's
lines around them ("1 warning, 2 notes"). The VS Code extension showed its problems in
English under a Japanese display language. How do these take a language, without
changing a byte of English, which `docs/llms.txt` and the tests quote?

**Decision**: the pattern of the scenarios and the policy text, one option per function.

- **The API**: an option `locale` (`"en"` by default, or `"ja"`) on the functions that
  make the messages, and no new function: `parse(source, { locale })` and
  `locate(source, { locale })` (new `ParseOptions`), `checkDiagram(source, { locale })`
  and `checkFixes(source, finding, { locale })` (new `CheckOptions`; the parse errors
  they throw follow it too), `readPolicy(value, { locale })` (new `PolicyReadOptions`)
  and `checkPolicy(diagram, policy, { locale })` (`PolicyOptions` extends it).
  `render()` passes its `locale` to the parse, so the errors of a drawing are in the
  language of its generated text. Another value is a `RangeError`, as in
  `accessibility.ts`. Errors of a program's use of the API (`maxWork`, `rules`) stay
  English, as every module's `RangeError`.
- **One table of words per language and module**: `parser.ts` (`ParseWording`, hints
  included), `check.ts` (`CheckWording`, the titles of the fixes included), `policy.ts`
  (`ProblemWording` inside the existing `PolicyWording`), `markdown.ts`
  (`MarkdownWording`: the problems of a block, the heading and place of an error shown
  in a page or told by the remark plugin), and `cli.ts` (`CliWording`).
  The type of the Japanese table is derived from the English one (`typeof EN`; an
  interface of its own until 2026-12-26), so a word missing in one does not compile. `test/locale.test.js` reads the English table of each module and fails
  when one of its entries has no case there whose Japanese is checked (kana or kanji,
  none of the English words, the same kind, place, steps, and edits); and it fails when
  a module writes a sentence outside its tables, which would be in one language only.
- **The words**: those of the scenarios and the policy text: レーン, ステップ, 分岐 (a
  decision), 矢印, 答え, フェーズ, ラベル; 開始, 終了, 帳票, データストア, サブプロセス
  for the shapes, and フォーク・ジョインのバー for a bar, since 分岐 is a decision here.
  Sentences in です・ます; the titles of fixes in the terse form of a menu (「…を削除する」).
  Names are quoted 「…」 in the findings and as in English ('…', "…") in the errors and
  the problems of rules, where they are code; code and JSON fields stay as written.
  Kinds (`single-branch`), severities in JSON, and keys are not translated.
- **The command line**: `--locale ja` makes the findings and their severity (警告,
  備考, as GCC's Japanese messages say), the parse errors, the summary
  (`flow.swim: エラー 1 件、警告 0 件、備考 2 件`), the problems of a rules file ("JSON
  ではありません" before the JSON parser's own words), and the warnings of a render and
  of `suiren markdown` Japanese. `check` lists `--locale` in its help now.
  `check --json`: `message` and the fixes' `title` follow the locale, being text for a
  person; a program matches `kind`, `severity`, and the keys, which do not change.
- **What stays English**: the help, usage errors, and the lines about files (`wrote`,
  `unchanged`, `out of date`, `watching`). They describe the command rather than the
  diagram; `--locale` is read with the arguments that a usage error is about; the help
  is the reference that the guide and scripts quote. The operating system's and Node's
  own messages (a file that cannot be read, a JSON syntax error) stay as Node gives
  them.
- **VS Code**: the problems, the titles of their quick fixes, and the error banner of
  the `.swim` preview follow VS Code's display language, as its screen reader text did.

- **Every path of a parse** takes the locale: `diffDiagrams` and `unitedDiagram` take
  `{ locale }` as a third argument, `findSwimlaneBlocks(markdown, { locale })` gives the
  problems of blocks in it, and `render`, `renderDiff`, `renderScrollable`,
  `renderMarkdown`, `syncMarkdownImages`, `renderSwimlaneHtml`, and the markdown-it and
  remark plugins pass their own `locale` (that of the generated text) to the parse.
  `suiren markdown`, `check`, `scenarios`, `policy` and `diff` pass `--locale`; the
  extension passes the display language to its problems, its comparison, and its
  Markdown preview.

**Limits**: the extension's own notices (a file that cannot be saved, a rename that is
refused, "Suiren: cannot compare …" around an error) stay English, as the help does.
The lines of `suiren markdown` about its files (`2 diagrams, unchanged`, `out of
date`) are lines about files and stay English. Layout errors (the limits of DD-073)
are English. A third language is a third table in each module.

The glossary of the Japanese texts and the rules for their quotes, colons, and spaces are DD-120.

**Note of 2026-12-27**: the tables now stand in files of their own, one beside each module that
has messages ([DD-149](DD-149-the-words-in-files-of-their-own.md)).

**Note, 2026-12-27**: the scenarios, the results of a policy, `readPolicy` and `checkPolicy` were removed ([DD-135](DD-135-rules-and-scenarios-leave.md)).
