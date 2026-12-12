// Generates the production of a machine assembled in a plant from its bill
// of materials (BOM) and bill of process (BOP), as a textbook describes it:
//
// - Design releases the 3D model and the BOM; production control plans the
//   schedule and orders parts: machined parts in house, sheet metal from a
//   supplier, purchased parts through receiving inspection, fasteners
//   picked from stock.
// - The warehouse picks the stock items and delivers every work order's
//   parts as a kit to the side of the cell or main line station that uses
//   them ("parts complete" there); the tool crib prepares the jigs,
//   tools, and gauges for each cell and the line.
// - Three sub-assembly cells (drive unit, transfer units, peripheral units)
//   and electrical assembly build units in parallel.
// - The main line builds the machine station by station, mounting each
//   unit when it is due; quality assurance checks the assembly, then the
//   machine is run, covered, inspected, and shipped.
//
// Every BOM line (an item with its quantity in one kit) is its own step,
// named "<kit>-<position> <item> ×<quantity>" (DD-033).
//
//   node examples/manufacturing/machine.mjs [lines] [unit code] > out.swim
//
// The whole machine with 1000 BOM lines is examples/large/machine.swim
// (heavy tier); the drive unit alone (unit DR) is
// examples/manufacturing/drive-unit.swim. Other sizes keep the structure
// and add or remove fastener lines.

/** People and places, in lane order. */
const LANES = [
  ["DE", "設計（3D CAD）"],
  ["PC", "生産管理"],
  ["PU", "購買"],
  ["MC", "機械加工"],
  ["SM", "板金（協力会社）"],
  ["RI", "受入検査"],
  ["WH", "部品倉庫（キッティング）"],
  ["TL", "治工具管理"],
  ["C1", "駆動ユニットセル"],
  ["C2", "搬送ユニットセル"],
  ["C3", "供給・周辺ユニットセル"],
  ["EL", "電装組立（配線・結線）"],
  ["ML", "本体組立ライン（本機）"],
  ["QA", "品質保証"],
  ["SH", "出荷"],
];

/** Tools, jigs, and gauges the tool crib prepares for each cell and the line. */
const TOOLING = {
  C1: "圧入治具・トルクレンチ・組立治具・ゲージ類",
  C2: "軸組立台・トルクレンチ・ダイヤルゲージ",
  C3: "調整治具・トルクレンチ・リークテスタ",
  EL: "圧着工具・絶縁抵抗計・回路計",
  ML: "精密水準器・ストレートエッジ・直角定規・吊り具・天井走行クレーン",
};

/**
 * Units built in the cells. Each kit becomes a sub-assembly through its
 * operations (with the tool each uses); the sub-assemblies of a unit are
 * then joined by the unit's operations, and the unit goes to the main line
 * station that mounts it. Parts by source: m = machined, s = sheet metal,
 * p = purchased; f = share of the fastener lines.
 */
const UNITS = [
  {
    code: "DR", name: "駆動部", cell: "C1", station: "ST6",
    kits: [
      { code: "DR1", name: "出力軸ユニット", f: 3,
        m: ["駆動出力軸", "軸受ハウジング", "前側軸受押え", "後側軸受押え", "内輪間座", "外輪間座", "防塵シールカラー", "ロックナット座金"],
        p: ["深溝玉軸受（出力側・前）×2", "円すいころ軸受 反出力側 ×2", "軸受用ロックナット 大", "オイルシール 一式", "ハウジング側面 Oリング"],
        ops: ["部品洗浄・寸法確認（マイクロメータ）", "軸受圧入（圧入治具・油圧プレス）", "予圧調整・ロックナット締付（トルクレンチ）", "ハウジング組込（油圧プレス）"] },
      { code: "DR2", name: "電磁ブレーキ", f: 2,
        m: ["ブレーキ板", "摩擦板", "ばね押え板", "ブレーキ取付フランジ", "ブレーキカバー"],
        p: ["圧縮ばね 一式", "電磁コイル（ブレーキ）", "ブレーキ摩耗検出スイッチ", "整流器（ブレーキ用）"],
        ops: ["ばね組込・ブレーキ板組付け", "制動トルク測定（デジタルトルク計）"] },
      { code: "DR3", name: "駆動ユニットケース", f: 3,
        m: ["ケース（鋳物）", "モータ取付ベース", "直結カップリングハブ", "減速機取付ブラケット", "出力側取付フランジ"],
        s: ["ケースカバー", "ケーブルダクト"],
        p: ["三相誘導モータ（駆動用）", "歯車式減速機", "オイルクーラ", "温度センサ", "モータ動力ケーブル"],
        ops: ["モータ・歯車減速機取付", "冷却配管接続（リークテスタ）"] },
    ],
    ops: ["出力軸ユニット組込・ブレーキ連結", "<出力軸の振れ 合格?>", "単体ならし運転（無負荷）"],
    rework: "振れ再調整（ダイヤルゲージ・軸受押え）",
  },
  {
    code: "TA", name: "搬送ユニット A", cell: "C2", station: "ST3",
    kits: [
      { code: "TA1", name: "搬送 A プーリ軸", f: 2,
        m: ["モータブラケット", "軸受ユニット取付座", "プーリブラケット", "カップリングスペーサ"],
        p: ["駆動プーリ軸（キー付き）", "軸受ユニット 駆動側 一式", "軸受ユニット 従動側 一式", "ロックナット M30"],
        ops: ["両端軸受ユニット組付（トルクレンチ）", "駆動軸の振れ確認（ダイヤルゲージ）"] },
      { code: "TA2", name: "搬送 A 駆動", f: 1,
        m: ["モータ取付フランジ"],
        p: ["ギヤードモータ 搬送用", "カップリング", "エンコーダケーブル", "動力ケーブル"],
        ops: ["ギヤードモータ・カップリング取付"] },
    ],
    ops: ["搬送 A ユニット結合・トルク確認"],
  },
  {
    code: "TB", name: "搬送ユニット B", cell: "C2", station: "ST2",
    kits: [
      { code: "TB1", name: "搬送 B プーリ軸", f: 2,
        m: ["モータブラケット", "軸受ユニット取付座", "プーリブラケット"],
        p: ["駆動プーリ軸（キー付き）", "軸受ユニット 駆動側 一式", "軸受ユニット 従動側 一式", "ロックナット M30"],
        ops: ["両端軸受ユニット組付（トルクレンチ）", "駆動軸の振れ確認（ダイヤルゲージ）"] },
      { code: "TB2", name: "搬送 B 駆動", f: 1,
        m: ["モータ取付フランジ"],
        p: ["ギヤードモータ 搬送用", "カップリング", "エンコーダケーブル", "動力ケーブル"],
        ops: ["ギヤードモータ・カップリング取付"] },
    ],
    ops: ["搬送 B ユニット結合・トルク確認"],
  },
  {
    code: "LF", name: "昇降ユニット", cell: "C2", station: "ST5",
    kits: [
      { code: "LF1", name: "昇降スプロケット軸", f: 2,
        m: ["モータブラケット", "軸受ユニット取付座", "プーリブラケット"],
        p: ["スプロケット軸（キー付き）", "軸受ユニット 駆動側 一式", "軸受ユニット 従動側 一式", "ロックナット M30"],
        ops: ["両端軸受ユニット組付（トルクレンチ）", "駆動軸の振れ確認（ダイヤルゲージ）"] },
      { code: "LF2", name: "昇降駆動・バランス", f: 2,
        m: ["モータ取付フランジ", "ブレーキ取付板", "カウンタウェイト取付金具", "チェーン端金具"],
        p: ["ブレーキ付ギヤードモータ 昇降用", "カップリング", "バランスおもり", "チェーン", "エンコーダケーブル", "動力ケーブル"],
        ops: ["ブレーキ付モータ取付", "チェーン張り・おもり調整"] },
    ],
    ops: ["昇降ユニット結合・ブレーキ保持確認"],
  },
  {
    code: "FD", name: "供給ユニット", cell: "C3", station: "ST7",
    kits: [
      { code: "FD1", name: "振動フィーダ", f: 2,
        m: ["フィーダベース", "ボウル取付台", "シュート受け", "レベル調整台"],
        s: ["フィーダカバー"],
        p: ["振動ボウル 一式", "電磁加振器", "加振制御器", "有無センサ", "姿勢検出センサ"],
        ops: ["ボウル組付・振幅調整", "供給量確認（カウンタ・タイマ）"] },
      { code: "FD2", name: "ピックアップ", f: 2,
        m: ["吸着ハンド", "ハンド取付板", "位置決めピン", "スライド軸"],
        p: ["真空エジェクタ", "エアスライド 小形", "近接スイッチ ×3"],
        ops: ["ピックアップ組付・吸着位置の合わせ込み"] },
      { code: "FD3", name: "供給シュート", f: 1,
        m: ["シュートガイド"],
        s: ["シュート板"],
        p: ["エアシリンダ 小形", "スピードコントローラ", "ゲート開閉センサ"],
        ops: ["シュート組付・作動確認"] },
    ],
    ops: ["フィーダ・ハンド結合", "供給ユニット単体の供給試験"],
  },
  {
    code: "CW", name: "冷却・搬出ユニット", cell: "C3", station: "ST8",
    kits: [
      { code: "CW1", name: "冷却水タンク", f: 1,
        s: ["タンク本体", "仕切り板", "フィルタかご", "タンクふた"],
        p: ["液面計", "ドレンバルブ", "ストレーナ（配管用）"],
        ops: ["タンク組立・漏れ確認（水張り）"] },
      { code: "CW2", name: "冷却水ポンプ・配管", f: 2,
        m: ["ポンプ取付台", "ノズル取付ブロック"],
        p: ["冷却水循環ポンプ 常用", "循環ポンプ 予備", "逆止弁", "圧力スイッチ", "フレキシブルノズル ×4", "配管継手", "ソレノイドバルブ"],
        ops: ["ポンプ・配管組付（耐圧試験）"] },
      { code: "CW3", name: "搬出コンベヤ", f: 1,
        s: ["コンベヤフレーム", "搬出シュート"],
        p: ["ゴムベルト", "ギヤードモータ 搬出用", "過負荷検出器"],
        ops: ["コンベヤ組立・空運転"] },
    ],
    ops: ["タンク・コンベヤ結合"],
  },
  {
    code: "LU", name: "潤滑・空圧ユニット", cell: "C3", station: "ST8",
    kits: [
      { code: "LU1", name: "集中潤滑", f: 1,
        m: ["分配弁ブロック"],
        p: ["自動給脂ポンプ", "定量分配弁 ×12", "潤滑チューブ", "油圧低下スイッチ"],
        ops: ["給脂ポンプ・分配弁組付"] },
      { code: "LU2", name: "空圧ユニット", f: 1,
        m: ["マニホールド"],
        p: ["フィルタレギュレータ", "ミストセパレータ", "電磁弁 5ポート ×6", "圧力計", "精密レギュレータ（計装用エア供給）"],
        ops: ["空圧機器組付・リーク確認（リークテスタ）"] },
    ],
    ops: ["潤滑・空圧パネル結合"],
  },
  {
    code: "EC", name: "制御盤・操作盤", cell: "EL", station: "ST9",
    kits: [
      { code: "EC1", name: "制御盤筐体", f: 1,
        s: ["盤本体", "扉", "取付板", "ダクトカバー"],
        p: ["盤用クーラ", "扉インターロックスイッチ", "配線ダクト"],
        ops: ["筐体組立・取付板固定"] },
      { code: "EC2", name: "電源・制御装置・ドライバ", f: 2,
        p: ["主幹ブレーカ", "漏電遮断器", "ノイズフィルタ", "DC24V 電源", "PLC 制御装置", "モータドライバ ×3", "インバータ", "電源回生モジュール", "I/O ユニット", "電磁接触器 ×4", "リレー ×12", "端子台 ×40"],
        ops: ["機器取付・盤内配線（圧着工具）"] },
      { code: "EC3", name: "操作盤", f: 1,
        m: ["旋回アーム"],
        s: ["操作盤筐体", "前面パネル"],
        p: ["表示器 一式", "キースイッチ", "非常停止ボタン", "手元操作スイッチ"],
        ops: ["操作盤組立・配線"] },
    ],
    ops: ["<導通・絶縁抵抗 合格?>"],
    rework: "配線修正（回路計）",
  },
];

/**
 * Main line stations in order, with the parts mounted directly on the line
 * (their kit), and the units that arrive there.
 */
const STATIONS = [
  { code: "ST1", name: "ベースフレーム据付・水平出し（水準器・基礎アンカーボルト）", f: 2,
    m: ["ベース（溶接）", "レベリングブロック ×6", "下段ガイド基準ブロック"], p: ["レベリングボルト M20 ×6", "アンカープレート ×6"] },
  { code: "ST2", name: "下段ガイドレール取付・平行度出し（ストレートエッジ）", f: 2,
    m: ["ガイドクランプ板 ×8", "ストッパブロック"], p: ["ガイドレール 下段 左右 ×2", "スライドブロック 下段 左右 ×4", "レール押えくさび ×20"] },
  { code: "ST3", name: "中段枠組付・上段ガイドレール取付（スコヤ・すきまゲージ）", f: 2,
    m: ["中段枠（溶接）", "中段枠調整板", "ガイドクランプ板 ×8"], p: ["ガイドレール 上段 左右 ×2", "スライドブロック 上段 左右 ×4"] },
  { code: "ST4", name: "作業台取付・フレームとの芯出し（ダイヤルゲージ）", f: 2,
    m: ["作業台（溶接）", "取付ブロック", "作業台端板 ×2"], s: ["作業台安全カバー"] },
  { code: "ST5", name: "上部フレーム結合・直角度出し（スコヤ・シム調整）", f: 3,
    m: ["上部枠（溶接）", "フレーム取付スペーサ ×4", "縦ガイド基準ブロック", "テーパノックピン ×4"], s: ["上部枠背面カバー"], p: ["縦ガイドレール 左右 ×2", "縦スライドブロック 左右 ×4", "吊りボルト M24 ×2"] },
  { code: "ST6", name: "駆動部取付・軸心合わせ（ダイヤルゲージ・シム）", f: 2,
    m: ["駆動部調整板", "駆動部ストッパ"], p: ["ケーブルチェーン 縦"] },
  { code: "ST7", name: "供給ユニット取付・供給位置のティーチング調整", f: 2,
    m: ["フィーダ取付ブラケット"], p: ["供給口防護板"] },
  { code: "ST8", name: "冷却水・潤滑・空圧の配管と漏れ確認", f: 2,
    p: ["潤滑配管セット", "エアホース", "冷却水供給ホース", "ドレンホース"] },
  { code: "ST9", name: "制御盤取付・機内配線・接地確認", f: 2,
    s: ["ケーブルダクト（機内）"], p: ["ケーブルチェーン 横", "ケーブルチェーン 前後", "機内配線ハーネス", "ケーブルグランド ×20"] },
  { code: "ST10", name: "通電・パラメータ設定・動作調整（全体）", f: 1 },
];

/** Exterior covers, mounted after the inspection and the run. */
const COVERS = { code: "CV", name: "外装カバー・前扉", f: 2,
  s: ["前面カバー", "左側面カバー", "右側面カバー", "天井カバー", "背面カバー", "前扉 左", "前扉 右", "ランプ取付ステー"],
  m: ["扉ローラ軸"], p: ["透明樹脂窓", "扉ロックスイッチ", "ガイドローラ", "レール保護板 下段", "レール保護板 上段", "縦保護カバー", "LED 作業灯", "3段表示灯"] };

/** Fasteners and small stock items, picked from the warehouse for every kit. */
const FASTENERS = [
  ...[4, 5, 6, 8, 10, 12, 16].flatMap((d) => [12, 16, 20, 25, 30, 40].map((l) => `六角穴付ボルト M${d}×${l}`)),
  ...[4, 5, 6].flatMap((d) => [8, 10, 12].map((l) => `皿小ねじ M${d}×${l}`)),
  ...[6, 8, 10].flatMap((d) => [6, 8, 10].map((l) => `止めねじ M${d}×${l}`)),
  ...[5, 6, 8, 10, 12].map((d) => `平行ピン φ${d}`),
  ...[6, 8, 10].map((d) => `テーパピン φ${d}`),
  ...[4, 5, 6, 8, 10, 12, 16].map((d) => `平座金 M${d}`),
  ...[4, 5, 6, 8, 10, 12, 16].map((d) => `ばね座金 M${d}`),
  ...["P10", "P14", "P18", "P22", "P26", "G30", "G45", "G60", "G80"].map((s) => `Oリング ${s}`),
  ...[6, 8, 10, 12].map((w) => `平行キー ${w}×${w}`),
  ...["A", "B"].flatMap((t) => [8, 12, 16].map((d) => `止め輪 ${t} ${d}`)),
  "ねじロック剤（中強度）", "グリース（リチウム系）", "結束バンド", "配線マーカ",
];

/** Quantities of fastener lines, by position (deterministic). */
const QUANTITIES = [4, 8, 2, 6, 12, 4, 16, 2, 8, 24, 6, 4];

/** Where each source's parts come from: the lane and the order they follow. */
const SOURCES = [
  { key: "m", lane: "MC", from: "MC: 加工指示" },
  { key: "s", lane: "SM", from: "SM: 板金発注" },
  { key: "p", lane: "RI", from: "PU: 購入品発注" },
];

/**
 * Builds the DSL source of the machine's production.
 *
 * @param {number} [lines] - Total BOM lines (default 1000)
 * @param {string} [only] - Code of a single unit to build alone (for example "DR")
 * @returns {string} DSL source
 */
export function machineSource(lines = 1000, only) {
  const units = only ? UNITS.filter((u) => u.code === only) : UNITS;
  if (units.length === 0) throw new Error(`Unknown unit ${only}`);
  const stations = only ? [] : STATIONS;
  const kits = [
    ...units.flatMap((u) => u.kits.map((k) => ({ ...k, at: u.cell, to: `${u.cell}: ${k.code} ${k.ops[0]}` }))),
    ...stations.map((s) => ({ ...s, at: "ML", to: `ML: ${stationStep(s)}` })),
    ...(only ? [] : [{ ...COVERS, at: "ML", to: "ML: 外装カバー取付" }]),
  ];
  // Every listed part is one line; fastener lines fill up to the total,
  // shared out by the kits' weights
  const listed = kits.reduce((sum, k) => sum + (k.m?.length ?? 0) + (k.s?.length ?? 0) + (k.p?.length ?? 0), 0);
  const weight = kits.reduce((sum, k) => sum + k.f, 0);
  let left = Math.max(0, lines - listed);
  const fasteners = kits.map((k, i) => {
    const n = i === kits.length - 1 ? left : Math.min(left, Math.round(((lines - listed) * k.f) / weight));
    left -= n;
    return n;
  });

  const used = new Set(["DE", "PC", "PU", "MC", "SM", "RI", "WH", "TL", ...units.map((u) => u.cell), ...(only ? [] : ["ML", "QA", "SH"])]);
  if (only) used.add("QA");
  const out = [
    "swimlane",
    only
      ? `# 産業機械：${units[0].name}の製造（部品表 ${Math.max(lines, listed)} 行、セル組立）`
      : `# 産業機械の製造（部品表 ${Math.max(lines, listed)} 行：部品手配からセル組立・本体組立ライン・検査・出荷まで）`,
    ...LANES.filter(([code]) => used.has(code)).map(([code, name]) => `${code} = ${name}`),
    "",
    "DE: (受注・仕様確定) --> DE: 3D モデル設計 --> DE: [/部品表・図面 出図/] --> PC: 日程計画・工程表作成 --> PC: 部品手配",
    "PC: 部品手配 --> MC: 加工指示",
    "PC: 部品手配 --> SM: 板金発注",
    "PC: 部品手配 --> PU: 購入品発注",
    "PC: 部品手配 --> WH: 在庫品ピッキング指示",
    "PC: 日程計画・工程表作成 --> TL: 治工具・測定器 校正確認",
  ];

  // Tool crib: one tooling set per cell and for the line
  const cells = [...new Set(units.map((u) => u.cell)), ...(only ? [] : ["ML"])];
  for (const cell of cells) {
    out.push(`TL: 治工具・測定器 校正確認 --> TL: ${toolingStep(cell)}`);
  }

  // Kits: every BOM line, gathered line-side at the cell or station that
  // uses them (the warehouse delivers each kit there)
  kits.forEach((kit, k) => {
    out.push("", `# ${kit.code} ${kit.name}`);
    const bar = `${kit.at}: [= ${kit.code} 部品揃い =]`;
    let position = 0;
    const line = () => `${kit.code}-${String(++position).padStart(3, "0")}`;
    const parts = [];
    for (const source of SOURCES) {
      for (const part of kit[source.key] ?? []) {
        const name = /×\d+$/.test(part) ? part : `${part} ×1`;
        parts.push({ from: source.from, lane: source.lane, name: `${line()} ${name}` });
      }
    }
    for (let f = 0; f < fasteners[k]; f++) {
      // A different run of the catalog for each kit
      const item = FASTENERS[(k * 13 + f) % FASTENERS.length];
      parts.push({ from: "WH: 在庫品ピッキング指示", lane: "WH", name: `${line()} ${item} ×${QUANTITIES[(k + f) % QUANTITIES.length]}` });
    }
    // One list per source (DD-047): the lane is written once, where it changes
    for (let i = 0; i < parts.length; ) {
      let end = i;
      while (end < parts.length && parts[end].from === parts[i].from) end++;
      let lane = parts[i].from.slice(0, parts[i].from.indexOf(":"));
      out.push(`${parts[i].from} --> {`);
      for (const part of parts.slice(i, end)) {
        out.push(`  ${part.lane === lane ? "" : `${part.lane}: `}${part.name}`);
        lane = part.lane;
      }
      out.push(`} --> ${bar}`);
      i = end;
    }
    out.push(`${bar} --> ${kit.to}`);
  });

  // Cells: a cell works through its work orders one after another, in the
  // order the main line needs the units: each kit's operations make a
  // sub-assembly, the unit's operations finish the unit, and the unit goes
  // to its station
  const due = (unit) => STATIONS.findIndex((s) => s.code === unit.station);
  for (const cell of [...new Set(units.map((u) => u.cell))]) {
    let prev = { node: `TL: ${toolingStep(cell)}`, arrow: "-->" };
    const next = (node) => {
      out.push(`${prev.node} ${prev.arrow} ${node}`);
      prev = { node, arrow: "-->" };
    };
    for (const unit of units.filter((u) => u.cell === cell).sort((a, b) => due(a) - due(b))) {
      out.push("", `# ${unit.name}（${cell}）`);
      for (const kit of unit.kits) for (const op of kit.ops) next(`${cell}: ${kit.code} ${op}`);
      for (const op of unit.ops) {
        next(`${cell}: ${op}`);
        if (op.startsWith("<")) {
          // A check: rework until it passes
          out.push(`${prev.node} --否--> ${cell}: ${unit.rework} --> ${prev.node}`);
          prev = { node: prev.node, arrow: "--合格-->" };
        }
      }
      const target = only ? `QA: ((${unit.name} 合格・ライン払出))` : `ML: ${stationStep(STATIONS[due(unit)])}`;
      out.push(`${prev.node} ${prev.arrow} ${target}`);
    }
  }
  if (only) return out.join("\n") + "\n";

  // Main line: station by station, then inspection, test run, covers, shipping
  out.push("", "# Main line (ML), inspection, and shipping");
  out.push(`TL: ${toolingStep("ML")} --> ML: ${stationStep(STATIONS[0])}`);
  out.push(STATIONS.map((s) => `ML: ${stationStep(s)}`).join(" --> ") + " --> QA: <組立精度 合格?>");
  out.push(
    "QA: <組立精度 合格?> --否--> ML: 精度再調整（シム・調整板の修正） --> QA: <組立精度 合格?>",
    "QA: <組立精度 合格?> --合格--> QA: 動作精度測定（位置決め・繰返し精度と補正値設定） --> QA: 騒音・振動測定（騒音計など） --> ML: 連続試運転（負荷をかけて長い時間）",
    "ML: 連続試運転（負荷をかけて長い時間） --> ML: 外装カバー取付 --> QA: <負荷試験・出荷検査 合格?>",
    "QA: <負荷試験・出荷検査 合格?> --否--> ML: 不具合処置 --> QA: <負荷試験・出荷検査 合格?>",
    "QA: <負荷試験・出荷検査 合格?> --合格--> QA: [/検査成績書/] --> SH: 防錆処理・梱包（木枠） --> SH: ((出荷))"
  );
  return out.join("\n") + "\n";
}

/** The main line step of a station: code and work. */
function stationStep(station) {
  return `${station.code} ${station.name}`;
}

/** The tool crib's step for a cell or the line. */
function toolingStep(cell) {
  const lane = LANES.find(([code]) => code === cell)[1].replace(/（.*$/, "");
  return `${lane} 治工具準備：${TOOLING[cell]}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.stdout.write(machineSource(Number(process.argv[2] ?? 1000), process.argv[3]));
}
