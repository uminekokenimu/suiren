/**
 * The messages of the forms of a text with ids (ids.ts) in English and in
 * Japanese (DD-106, DD-149).
 */

import type { Locale } from "./types.js";

/** The messages in one language */
const EN = {
  noIdLeft: (highest: number) => `No id is left: the highest one is ${highest}`,
  /** A step whose name means something else at a place that has only its id */
  noNameHere: (reference: string, name: string) => `The step '${reference}' cannot be written as '${name}' here: the text would mean something else`,
};

export type IdWording = typeof EN;

const JA: IdWording = {
  noIdLeft: (highest) => `これ以上 id を付けられません。最大の id は ${highest} です`,
  noNameHere: (reference, name) => `ステップ「${reference}」は、ここでは「${name}」と書けません。文の意味が変わってしまいます`,
};

/** The messages in a language */
export const wording = (locale: Locale | undefined): IdWording => (locale === "ja" ? JA : EN);
