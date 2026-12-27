/**
 * Diagrams with a long label on most arrows, and a diagram drawn with one
 * line for every label: what the tests of long labels compare a drawing
 * with (DD-156). labelguard.test.js runs a few of the seeds, and
 * heavy/labelguard.test.js all of them (DD-110).
 */

import assert from "node:assert";
import { parse } from "../dist/index.js";
import { layoutWithEffort } from "../dist/layout.js";
import { integrate } from "../dist/integrating.js";
import { ask } from "../dist/asking.js";
import { plainSums } from "../dist/evaluation.js";
import { linesMissing, route } from "../dist/routing.js";
import { even, label } from "../dist/labelling.js";
import { place, roomier } from "../dist/placement.js";
import { finish, leastArea, withMarks, withTitle } from "../dist/finishing.js";

/** Labels wider than 120 px at the default size: each can be written on two lines */
const ENGLISH = [
  "a label that is rather long for the gap",
  "Send back with comments",
  "approved by the manager after review",
  "The goods are not in stock and must be ordered",
  "Cancel the whole order now",
  "ask the customer for the missing papers",
];
const JAPANESE = ["担当者が内容を確認してから差し戻す", "在庫がないため発注を依頼する", "承認された申請書を経理部へ送付する", "お客様に不足書類を確認する", "金額が十万円を超える場合は部長へ"];
const NAMES = ["Take order", "Check stock", "Pack goods", "Send bill", "File it", "Call back", "Plan work", "Close case"];

/** How many diagrams {@link longLabelDiagram} makes that differ in kind: every seed below this is one */
export const LONG_LABEL_SEEDS = 900;

/** Numbers from 0 to 1 that follow from a seed alone */
function numbers(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

/**
 * A small diagram with a long label on most of its arrows: two to six lanes,
 * upright or horizontal, four to seven steps in a row with one decision, whose
 * second answer goes back or on past the next step, and at times an arrow
 * from the last step back to the first. The labels are English, Japanese, or
 * both; the seed says which, and how many lanes, so that every thirty seeds
 * in a row hold every combination.
 *
 * @param seed - A whole number from 0
 * @returns The source of the diagram
 */
export function longLabelDiagram(seed) {
  const next = numbers(seed * 7919 + 17);
  for (let k = 0; k < 5; k++) next();
  const pick = (list) => list[Math.floor(next() * list.length)];
  const lanes = "ABCDEF".slice(0, 2 + (seed % 5)).split("");
  const horizontal = Math.floor(seed / 5) % 2 === 1;
  const texts = [ENGLISH, JAPANESE, [...ENGLISH, ...JAPANESE]][Math.floor(seed / 10) % 3];
  const count = 4 + Math.floor(next() * 4);
  const steps = Array.from({ length: count }, (_, k) => ({ lane: pick(lanes), name: NAMES[k] }));
  const decision = 1 + Math.floor(next() * (count - 3));
  const step = (k) => `${steps[k].lane}: ${k === decision ? `<${steps[k].name}?>` : steps[k].name}`;
  const lines = [`swimlane${horizontal ? " horizontal" : ""}`, ...lanes.map((lane) => `${lane} = Lane ${lane}`)];
  for (let k = 0; k + 1 < count; k++) {
    const arrow = k === decision || next() < 0.5 ? `--${pick(texts)}-->` : "-->";
    lines.push(`${step(k)} ${arrow} ${step(k + 1)}`);
  }
  // The second answer of the decision: back to an earlier step, or on past the next one
  const other = next() < 0.5 ? Math.floor(next() * decision) : Math.min(count - 1, decision + 2);
  lines.push(`${step(decision)} --${pick(texts)}--> ${step(other)}`);
  if (next() < 0.4) lines.push(`${step(count - 1)} --${pick(texts)}--> ${step(0)}`);
  return `${lines.join("\n")}\n`;
}

/**
 * The parts of the tool with one line asked for every label on every round.
 * They have no second look at labels: each is written one way.
 */
const ONE_LINE_EACH = {
  ask,
  route,
  label,
  even,
  finish,
  withTitle,
  withMarks,
  leastArea,
  plainSums,
  linesMissing,
  roomier,
  place: (content, settings, hints = [], kept) => place(content, settings, [...hints, { ask: "oneLine" }], kept),
};

/**
 * Whether a diagram is drawn in document mode, which is one drawing: overview
 * mode draws a diagram twice and keeps the smaller (DD-126).
 *
 * @param source - The source of the diagram
 * @param options - Layout options
 * @returns Whether {@link drawnWithOneLine} draws it
 */
export function isInDocumentMode(source, options = {}) {
  return (options.mode ?? parse(source).mode ?? "document") === "document";
}

/**
 * Draws a diagram in document mode with one line for every label of an
 * arrow, also a long one.
 *
 * @param source - The source of the diagram, which names no other mode
 * @param options - Layout options, which name no other mode
 * @returns The drawing, and the passes of the router that it took
 */
export function drawnWithOneLine(source, options = {}) {
  assert.ok(isInDocumentMode(source, options), "one line for every label is asked of document mode alone");
  return integrate({ content: { ...parse(source) }, mode: "document", settings: options, maxWork: Infinity }, ONE_LINE_EACH);
}

/**
 * A diagram as the tool draws it, against the same diagram with one line for
 * every label.
 *
 * @param source - The source of the diagram
 * @param options - Layout options
 * @returns Both drawings, and the area of the first as a share of the second's: more than 1 where the long labels cost room
 */
export function againstOneLine(source, options = {}) {
  const { result } = layoutWithEffort(parse(source), options);
  const { result: oneLine } = drawnWithOneLine(source, options);
  return { result, oneLine, share: (result.width * result.height) / (oneLine.width * oneLine.height) };
}
