# DD-116: Lists Written With Commas

**Status**: Current. Found by a review.

**Question**: people used to JSON, YAML's flow lists, or Mermaid, and language models,
write the members of a list with commas. `B: Pick,` on a line of a list became a step
named `Pick,`, and the check said nothing; a later `B: Pick` was then a second step. A
one-line `{ B: Pick, B: Pack }` became one plain step, and the check told the writer to
make it a decision, `<B: Pick, B: Pack>`, which was not what was meant.

**Decision**: two warnings of the kind `looks-like-shape`, each with a fix.

- **A name that ends in a comma or a semicolon** (`,` `，` `、` `;` `；`, with the spaces
  before it): "'Pick,' in lane B ends in ',', which is part of its name: steps are not
  separated by commas (a list has one member per line); write Pick" / 「レーン B の
  「Pick,」の末尾の「,」は名前の一部になります。ステップはカンマで区切りません（リストには
  1 行に 1 つずつ書きます）。「Pick」と書いてください」 (in the terms and marks of DD-120). It applies to every step, in a list or
  not: a semicolon ends a statement of Mermaid (`A-->B;`). The fix, preferred, takes the
  mark off wherever the step is written ("Take the ',' off the end of the name" /
  「名前の末尾の「,」を削除する」); where the name without it is another step, the two
  become one, which is what was meant. A name that ends in a character reference
  (`&amp;`) is left alone.
- **Steps in braces between commas on one line**: "'{ B: Pick, B: Pack }' in lane A is
  one plain step: braces on one line make no list, and commas do not separate steps;
  write { at the end of the line before the members, each of the 2 members on a line
  of its own, and } at the start of the line after them" / the same in Japanese. It
  replaces the hint toward a decision only where **every part between the commas is a
  step written with the alias of a lane** of the diagram, `ALIAS: name` (`:` or `：`),
  as a member of a list that names its lane is written; everything else in braces keeps
  the hint toward a decision and its preferred fix "Write <...>", as before. The fix, preferred, writes the list: `{` where the step stood,
  each member on a line of its own indented two spaces more, and `}` before what
  followed ("Write the 2 members as a list, one per line" / 「2 個のメンバーを 1 行に
  1 つずつのリストにする」). It is offered only where the result parses and no step in
  braces is left: not where the same step is written twice, nor inside a list (lists do
  not nest).

**What decides between a list and a decision** (corrected after a review found the
first rule too wide): the first version took any braces that hold a comma for a list,
and so called Mermaid's decisions with a comma in their question lists, without a fix:
`{Paid, shipped?}`, `{1,000 yen or more?}`, `{入金済み、出荷済み?}`. A comma is common in
a question; a lane's alias before every part is not, and it is what someone who meant
steps writes. So the aliases alone decide:

- `{Paid, shipped?}`, `{1,000 yen or more?}`, `{入金済み、出荷済み?}`: no part has an
  alias, a decision.
- `{B: Pick, Pack}`: one part without an alias, a decision. A list on one line whose
  later members leave their lane out cannot be told from a question that begins like a
  step; the decision hint is the old behaviour and the safer one, and the writer who
  meant a list sees its form in the hint for `{ B: Pick, B: Pack }` once the alias is
  written.
- `{Q: Pick, R: Pack}` where `Q` and `R` are no lanes: a decision. An alias of no lane
  would make the list fail to parse.
- `{B: Pick?, B: Pack?}`: every part has a lane's alias, a list, though the parts end
  in `?`. A question mark is part of many step names ("Approved?") and says nothing of
  lists; arrows with answers out of the braces do not change it either, since a list's
  arrows out are written the same way. Such a step is written on several lines, and the
  fix is offered only where the list resolves where it is written once.

**Why no new kind**: the findings are about the list, a form written with braces, as the
existing hint for braces is; `looks-like-shape` already holds "a form of another
notation that this DSL does not read as such", and a program that acts on findings by
kind (a fix, a filter) needs no new case. The guide for language models says "one
member per line, no commas" in its table of the grammar; it got no row of its own in
its mistakes, since its size is bounded (DD-082) and the check now tells the mistake.
