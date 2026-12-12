/**
 * The rules of the Japanese texts (DD-120), as a test can see them: the
 * terms of the glossary, quotes, colons, and spaces. Shared by the tests
 * of the package's tables (test/locale.test.js) and the extension's
 * (test/swim.test.js, test/vscode.test.js).
 */

/** Kana (without the middle dot ・, which is punctuation) and kanji */
const JA = "぀-ヺー-ヿ㐀-鿿";

/** Words that the glossary replaced: a step is ステップ, a decision 分岐, a fork or join bar 並列の開始・合流 */
export const BANNED = /工程|判断|フォーク|ジョイン/;

/**
 * What breaks the rules in one Japanese text.
 *
 * - No term the glossary replaced.
 * - Names, answers, and source to type are quoted with 「」, never with
 *   '…'; JSON's "…" only where the text speaks of a rules file (`json`).
 * - Outside 「」, a colon after Japanese is full-width.
 * - Outside 「」, a half-width number or Latin word stands apart from
 *   Japanese by a space (punctuation and brackets need none).
 *
 * @param {string} text
 * @param {{ json?: boolean }} [options]
 * @returns {string[]} The rules broken, empty when none is
 */
export function japaneseProblems(text, { json = false } = {}) {
  const problems = [];
  if (BANNED.test(text)) problems.push(`a replaced term: ${BANNED.exec(text)[0]}`);
  let plain = text.replace(/「[^」]*」/g, "「」");
  if (/'[^'\n]*'/.test(plain)) problems.push("quoted with '…'");
  if (json) plain = plain.replace(/"[^"]*"/g, '""');
  else if (plain.includes('"')) problems.push('quoted with "…"');
  if (new RegExp(`[${JA}]: `).test(plain)) problems.push("an ASCII colon after Japanese");
  if (new RegExp(`[${JA}][0-9A-Za-z]|[0-9A-Za-z][${JA}]`).test(plain)) problems.push("no space between Japanese and a half-width word or number");
  return problems;
}
