/**
 * The fixed links of the playground's version 1 (DD-160), packed by Node.js:
 * test/playground-share.test.js reads them in Node.js, and
 * tools/visual-pages.mjs opens them in each browser engine.
 *
 * They tell when a change would break links that were made before: links
 * like these may have been sent to people. They are not made again when
 * the packing changes; a change that breaks them is a choice to state.
 */

/** Each link with the text and the options that it must give */
export const FIXED = [
  {
    name: "an English diagram",
    part: "#v1=eJxty7EKwjAURuFX-YlLM-QFgq1DujhZyJolpHcyvReaCErx3eUuguB44DuH6fTsxpsTbvtKe-KAEeHRumxaESNirtQSJw4ew1JzIYhaC-cmRI_zldG6lPtlSvzbcO5FTZ3OwyxM1v5BLF8TMheqlVaF5v0BE7AxOg",
    text: "# Order\nC = Customer\nS = Sales\n\nC: (Place order) --> S: <In stock?>\nS: <In stock?> --yes--> C: ((Done))\nS: <In stock?> --no--> C: ((Cancelled))\n",
    options: { horizontal: false, uniform: false, side: false, laneOrder: false },
  },
  {
    name: "a Japanese diagram with horizontal lanes",
    part: "#v1=eJyrVipJrShRslJSVni-Yv6LtRti8hwVbBWeT9n8YnX3i4bWmDwnBVuFl80rXk7dHpMXk-dopaDxYuv2Zws7NBV0de0UnKwUbJ517n-xqvf9nvl2MXmofAVd3ceN6x83toCUgrRqPNu468XiRoUP8_s6NTWxKm8Bow6oDohdj5smPZ-95XHjzJg8JR2ljPyizKr8vJLEHCWrkqLS1FoA3nZdQA",
    text: "# 稟議\nA = 申請者\nB = 部長\n\nA: (起案) --> B: <承認？>\nB: <承認？> --はい--> A: ((決裁 🎉))\nB: <承認？> --いいえ--> A: 起案を直す\n",
    options: { horizontal: true, uniform: false, side: false, laneOrder: false },
  },
];
