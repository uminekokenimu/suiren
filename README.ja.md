# suiren

テキストからスイムレーン図を描くツールです。だれが、何を、どの順に行うかを書くと、suiren が SVG の図にします。

英語版 [README.md](README.md) の日本語版です。基準になるのは英語の文書で、詳しい文書も英語で書かれています。

**ブラウザーで試せます。** インストールは要りません: <https://uminekokenimu.github.io/suiren/>
（プレイグラウンド。画面は英語です。書いた内容はどこにも送信されません）

```swimlane readme-ja-repair
# 自転車の修理：受付から引き渡しまで
C = お客様
R = 受付
M = 整備士

C: (修理の依頼) --> R: 自転車を預かる --> M: 点検と見積もり --> C: <見積もりを承諾する?>
C: <見積もりを承諾する?> --はい--> M: 修理する --> R: 自転車を渡す --> C: ((引き取り))
C: <見積もりを承諾する?> --いいえ--> R: 自転車を渡す
```

<!-- suiren:begin readme-ja-repair -->
![自転車の修理：受付から引き渡しまで](docs/diagrams/readme-ja-repair.svg)
<!-- suiren:end -->

## 特長

- **テキストが原本です。** つながりを 1 行ずつ書くので、変更は差分で読めます。図は、説明する対象のコードや手順書と同じ場所に置けます。
- **担当がひと目で分かります。** 箱と矢印だけでなく、どのステップをだれが行うかがレーンで見えます。別の担当への受け渡しは、レーンをまたぐ矢印で分かります。前へ戻る矢印は破線になり、同じステップに入る矢印は 1 本にまとまります。
- **色に頼りません。** 形と線の太さで意味を表します。印刷でも、白黒でも、ダークテーマでも同じように読めます（コマンドで作った図は、読む人のテーマに合わせて切り替わります。`render()` は、指定しなければライトテーマで描きます）。
- **日本語がきちんと使えます。** 名前には、どの言語の文字も使えます。日本語は文節や単語の切れ目で改行します。日本語入力をオンにしたまま打った記号（`ーー＞`）も矢印として読みます。`--locale ja` を付けると、点検の指摘、エラー、結果が日本語になります。VS Code の表示言語が日本語なら、拡張機能の表示も日本語になります。
- **ほかに入れるものがありません。** 実行時に依存するパッケージも、フォントエンジンも、ブラウザーも要りません。Node.js 22 以降か、ES モジュールを読み込める Web ページで動きます。
- **大きな図も描けます。** 30 ステップの業務も、1000 点の部品からなる機械も描けます。同じ名前を 2 通りに書いてしまった箇所は、`suiren check` が見つけます。

Mermaid でもスイムレーン図を描けます。[同じ流れを両方で描き、それぞれにあるものを並べた比較](docs/COMPARISON.md) (英語)があります。

## はじめかた

**コマンドで 1 枚描く**（インストール不要）:

```sh
# writes flow.svg next to it
npx https://github.com/uminekokenimu/suiren/releases/download/v0.3.1/suiren-0.3.1.tgz flow.swim
```

`flow.swim` と同じ場所に `flow.svg` ができます。使われるのは、ビルド済みの[リリース](https://github.com/uminekokenimu/suiren/releases) (英語)です。`npx github:uminekokenimu/suiren#v0.3.1 flow.swim` と書くと、同じ版をソースから動かします。こちらはダウンロードが大きく、最初に手元でビルドします。`#v0.3.1` を付けないと、最新の `main` になります。

**コマンド `suiren` を入れる**（同じファイルから、1 回だけ）:

```sh
npm install --global https://github.com/uminekokenimu/suiren/releases/download/v0.3.1/suiren-0.3.1.tgz
suiren flow.swim --watch    # again whenever the file changes
suiren check flow.swim      # likely mistakes that still draw
suiren diff old.swim flow.swim > changes.svg  # what changed, as one picture
```

2 行目から順に、ファイルを保存するたびに描き直す、図にはなるものの間違いらしい箇所を探す、2 つの版の違いを 1 枚の図にする、というコマンドです。

**Markdown に書く**: 図を ```` ```swimlane ```` のコードブロックに書き、`suiren markdown README.md` を実行します。コマンドは SVG を書き出し、ブロックのすぐ後に画像のリンクを置きます。GitHub で表示されるのはこの画像です（[ガイド](docs/GUIDE.md#writing-diagrams-inside-markdown) (英語)）。

**プログラムから使う**:

```js
import { render } from "suiren";

const svg = render(source, { theme: "auto" });   // an SVG string; throws SwimlaneProcessingError with line and column
```

`render` は SVG の文字列を返します。書き方に誤りがあると、行と列の付いた `SwimlaneProcessingError` を投げます。

**VS Code で書く**: [`vscode/`](vscode/README.md) (英語)の拡張機能を使うと、`.swim` ファイルを書きながらプレビューできます。レーンとステップの入力補完、名前の変更、定義と参照への移動、問題の表示とクイックフィックス、最後のコミットからの変更の図示もできます。Markdown のプレビューでは、ブロックが図になります。

## 書き方の早見表

| 描くもの | 書き方 |
|---------|-------|
| レーン | `R = 受付` |
| ステップと、次への矢印 | `C: 依頼する --> R: 自転車を預かる` |
| 矢印のラベル | `C: <承諾する?> --はい--> M: 修理する` |
| 分岐、開始、終了 | `C: <承諾する?>`、`C: (修理の依頼)`、`C: ((引き取り))` |
| 同じステップをもう一度（分岐の合流、前へ戻る流れ） | 同じレーンと名前をもう一度書く |
| 直前と同じレーンのステップ | `M: 点検する --> <部品はある?>` |
| 並行する作業 | `R: [= 分かれる =] --> M: 修理する` … `--> R: [= そろう =]` |
| サブプロセス、データストア、書類 | `M: [[ 分解整備 ]]`、`R: [(顧客台帳)]`、`R: [/見積書/]` |
| ほかの種類の線 | `..>` 点線、`==>` 太線、`---` 矢じりなし、`<-->` 両向き |
| ステップの名前の下に付ける注記 | `note M: 点検する = 当日中` |
| 強調、ステップの番号 | `mark M: 点検する`、`swimlane numbered` |
| 図の上に出すタイトル | `title 自転車の修理` |
| コメント | `# 行の終わりまで` |

このほかに、フェーズ（流れの段階を表す、全レーンを横切る帯）、レーンのグループ（1 つの会社の各部署を会社名でまとめるなど）、複数のレーンにまたがるステップ、ステップの ID（図には出ない番号）、一覧、複数行にわたる文、図どうしのリンク、タイマー、メッセージ、凡例、横向きのレーンがあります。すべての書き方は [docs/DSL.md](docs/DSL.md) (英語)にあります。よく出てくる形は[クックブック](docs/COOKBOOK.md) (英語)にまとめてあります。差戻しのある承認、並行作業、期限を過ぎたときの上位者への連絡、実施の記録、段階に分かれた流れ、まとまりのあるレーン、持ち物、番号で引く手順書、変更したステップ、何の図かが分かる図などです。

## ギャラリー

<table>
<tr>
<td width="50%"><a href="examples/README.md#business-processes"><img src="examples/business/onboarding.svg" alt="新入社員の受け入れ。3 つの部署が並行して準備する"></a><br>業務プロセス：新入社員の受け入れ（並行作業あり）</td>
<td width="50%"><a href="examples/README.md#horizontal-lanes"><img src="examples/horizontal/release.svg" alt="並行して確認を行うソフトウェアのリリース。レーンは横向き"></a><br>横向きのレーン：ソフトウェアのリリース</td>
</tr>
<tr>
<td><a href="examples/README.md#beyond-business-processes"><img src="examples/technical/oauth-pkce.svg" alt="ブラウザー、アプリ、サーバーの間で進む、PKCE 付きの OAuth 認可コードフロー"></a><br>業務のほかにも：通信の手順</td>
<td><a href="examples/README.md#manufacturing"><img src="examples/manufacturing/assembly.svg" alt="部品の受け入れから出荷までの組立工程"></a><br>製造：部品のキットから、1000 点の部品からなる機械まで</td>
</tr>
</table>

すべてのサンプルは、元のテキストと一緒に[ギャラリー](examples/README.md) (英語)にあります。

## 次に読むもの

| したいこと | 読むもの |
|-------------|------|
| 最初の 1 枚を描く | [docs/ja/GETTING-STARTED.md](docs/ja/GETTING-STARTED.md) |
| 大きさ、色、テーマ、モードを決める。API、コマンド、Markdown、プラグインを使う | [docs/GUIDE.md](docs/GUIDE.md) (英語) |
| 図を書く。すべての書き方を調べる | [docs/DSL.md](docs/DSL.md) (英語) |
| よくある形から書き始める | [docs/COOKBOOK.md](docs/COOKBOOK.md) (英語) |
| 言語モデルに図を書かせる。プロンプトに貼る 1 ページ（パッケージにも `docs/llms.txt` として入っていて、`suiren guide` で表示できます） | [docs/llms.txt](docs/llms.txt) (英語) |
| VS Code で使う | [vscode/README.md](vscode/README.md) (英語) |
| 変更点を見る | [CHANGELOG.md](CHANGELOG.md) (英語) |
| suiren そのものを変更する | [CONTRIBUTING.md](CONTRIBUTING.md) (英語)、次に [docs/README.md](docs/README.md) (英語) |

## 開発

```
npm install
npm test                # builds, then runs the fast tests (about 30 s on four cores)
npm run examples        # regenerates the sample SVGs and the diagrams in the documents
```

`npm test` はビルドしてから速いテストを実行します（4 コアで約 30 秒）。`npm run examples` は、サンプルの SVG と文書の図を作り直します。ほかのコマンド（時間のかかるテスト、Chromium での見た目の確認、PNG と PDF への書き出し、VS Code 拡張機能のパッケージ作成）は、[CONTRIBUTING.md](CONTRIBUTING.md) (英語)と `package.json` のスクリプトにあります。ローカルの Web サーバー（`npx serve .`）で `examples/browser-example.html` を開くと、書いたそばから図になるエディターをブラウザーで使えます。[プレイグラウンド](https://uminekokenimu.github.io/suiren/)と同じページです (DD-122)。

## ライセンス

MIT
