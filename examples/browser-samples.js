// The samples that the browser example offers (examples/browser-example.html,
// also the playground on GitHub Pages, DD-122). Each is small enough to read at
// once and shows lanes, a decision with labelled answers, and one more feature.
// test/pages.test.js parses, draws, and checks every one.

/**
 * @typedef {object} Sample
 * @property {string} id - Value of the sample's option in the page
 * @property {string} name - What the picker shows
 * @property {string} lang - Language of the sample's text (BCP 47)
 * @property {string} source - The diagram in the DSL
 */

/** @type {readonly Sample[]} The first one is drawn when the page opens */
export const SAMPLES = [
  {
    id: "order",
    name: "Order processing (data and documents)",
    lang: "en",
    source: `# Order processing
C = Customer
S = Sales
W = Warehouse
AC = Accounting

C: (Place order) --> S: Receive order --> S: <In stock?>
S: <In stock?> --yes--> W: Pick items --> W: Ship --> C: Receive package --> C: ((Done))
S: <In stock?> --no--> C: Backorder notice --> C: ((Cancelled))
S: Receive order --> AC: [/Invoice/] --> C: Pay --> AC: [(Ledger)]
`,
  },
  {
    id: "expense",
    name: "経費精算（フェーズと差し戻し）",
    lang: "ja",
    source: `# 経費精算
E = 社員
M = 上長
F = 経理

phase 申請
E: (領収書を受け取る) --> E: 精算書を作る
phase 承認
E: 精算書を作る --> M: <承認する？>
M: <承認する？> --差し戻し--> E: 精算書を作る
phase 支払
M: <承認する？> --承認--> F: 内容を確認する --> F: 振り込む --> E: ((入金を確認))
`,
  },
  {
    id: "release",
    name: "Release (horizontal lanes, parallel work)",
    lang: "en",
    source: `swimlane horizontal
# A release
D = Developer
CI = CI
R = Reviewer

D: (Open pull request) --> CI: [= Start checks =]
CI: [= Start checks =] --> CI: Run tests --> CI: [= All done =]
CI: [= Start checks =] --> R: Review --> CI: [= All done =]
CI: [= All done =] --> R: <Approve?>
R: <Approve?> --changes--> D: Fix --> CI: [= Start checks =]
R: <Approve?> --yes--> D: Merge --> D: ((Released))
`,
  },
];
