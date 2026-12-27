# DD-120: One Voice in the Japanese Texts

**Status**: Current. Found by a review of every generated Japanese text. It extends DD-106 (the messages) and DD-111 (the
extension's own texts).

**Problem**: the modules spoke with different words and marks. A step was ステップ in
the check and 工程 in the text for screen readers and the difference; 分岐 was a
decision in the check and a parallel split in the text for screen readers, which called
a decision 判断. Names were quoted with 「」, '…' and JSON's "…"; colons and the spaces
around numbers differed; the step descriptions joined names that hold 、 with 、 and
nested brackets.

**Decision**: one glossary and one set of marks for every Japanese text of the package
and the extension.

| Thing | Term |
|-------|------|
| lane | レーン |
| step | ステップ (a plain one: 普通のステップ) |
| decision | 分岐 |
| answer (an arrow's label at a decision) | 答え; any other label: ラベル |
| arrow | 矢印; a line without a head: 矢じりのない線 |
| fork, join, the bar of both | 並列の開始, 並列の合流, 並列の開始・合流 |
| start, end | 開始, 終了 |
| phase | フェーズ |
| group | グループ |
| note | 注記 |
| loop | ループ |
| scenario | シナリオ |
| rule (of a policy) | ルール |
| block (in Markdown) | ブロック |
| alias of a lane | 別名 |

Banned, because they named one of these another way: 工程, 判断, フォーク, ジョイン.

**Quotes**:

- A name from the diagram (a step, a lane, a phase, a group, a title, a rule's name)
  and an answer stand in 「」 wherever they stand in a sentence.
- Source to type (an arrow, a line, a form such as 「note 別名: ステップ = 文」, a word of
  the DSL) stands in 「」 too; inside the quotes it is exactly what is typed, ASCII
  colons and all. Two exceptions, where nothing else stands beside it: the rest of a
  fix's title after its colon (`矢印を出ていく側のステップから書く：B: 出荷 --> A: 受付`),
  and a line that lists a step or an arrow as written (`ステップ追加：A: 受付`, the lines
  of a scenario or a way, `営業：受付`).
- JSON's "…" only for what a rules file holds as JSON (its fields, `"steps"`, and the
  form `"別名: 名前"`). '…' is not used.
- File names and paths stand bare (`Suiren: flow.swim を保存できません`).

**Colons**: the full-width ： after Japanese and after a label of a line (`前のステップ：`,
`シナリオ 1：`, `営業：受付`); ASCII `: ` only inside source to type and after `Suiren`.

**Spaces**: a half-width number or Latin word stands apart from Japanese by one space on
each side (`矢印 17 本`, `2 レーン`, `手順 1`, `VS Code の`), none next to punctuation or
brackets (`（2 回目）`, `「Q」`, `、`).

**The text for screen readers** (item 6; the English got the same care in DD-045's addition of 2026-12-10): names in 「」, so the 、 that joins them can
no longer be taken for one inside a name; an answer says when it is taken,
`「はい（引当済み）」の場合は「在庫引当」`, so no brackets stand in brackets; on the way in it says from which step and by which answer,
`前のステップ：「在庫あり?」から「はい」で`, since `の場合は` there reads as a condition; a group is
`グループ「社内」の「営業」と「倉庫」`; a count of zero is left out (`経路：後に 5 ステップ。`
after 最初のステップ, nothing for a step alone).

**The settings** (item 8): `setting.mode.enum.document` is 「印刷・GitHub 向け（既定）：受け渡しを同じ行に並べます」,
`setting.mode.enum.overview` ends 「名前を狭い幅で折り返します」. The English stays.

**By test**: `test/japanese.js` holds the rules a test can see (no banned term, no
'…', JSON's "…" only for rules files, no ASCII colon after Japanese outside 「」, a
space between Japanese and half-width words), applied by `test/locale.test.js` to the
findings, the fix titles, the parse errors, the problems of rules, the text for screen
readers, the scenarios, the results of rules, the difference and the Markdown problems,
and by `test/swim.test.js` to the extension's words and its `package.nls.ja.json`; the
source of every table is searched for the banned terms. English is unchanged byte for
byte.

Proofread as a whole (about 400 texts, called with their parameters filled in), 20 texts corrected: wording that said something else than the English (a step "named like" a lane, brackets "in" a name, a block "of" N lines for one "on line" N), stiff forms (属せる, 入れるグループ), source to type left bare (legend arrows, the words of the first line, the kinds of a rules file), and two names joined with と.

**Note, 2026-12-27**: the scenarios and the policy rules, and with them their terms in the glossary and their texts, were removed ([DD-135](DD-135-rules-and-scenarios-leave.md)).
