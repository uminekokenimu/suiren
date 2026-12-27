/**
 * The words of the difference in text (diff.ts) in English and in Japanese
 * (DD-106, DD-149), and the changes that they tell and the drawing does not.
 */

import type { Change, Locale } from "./types.js";

/** What else may change, told in the text and not drawn as a change. */
export type DiffTopic = "title" | "phase" | "step-phase" | "group" | "legend" | "orientation" | "mode" | "numbered" | "alias";

/**
 * A change that is told and not drawn: the title, a phase, the phase of a
 * step, a group of lanes, an entry of the legend, or a word of the first line.
 */
export interface OtherDiff {
  readonly topic: DiffTopic;
  readonly change: Change;
  /** The phase, the group, the step ("ALIAS:Name"), the legend's entry, or the lane whose alias changed (its name) */
  readonly name?: string;
  /** The lanes of the step, when it lies across lanes (DD-124) */
  readonly lanes?: readonly string[];
  /** The old value: the title, a step's phase, a group's lanes, the orientation, the mode, a lane's alias */
  readonly old?: string;
  /** The new value */
  readonly new?: string;
}

/** The words of the text in one language */
const EN = {
  none: "No changes.",
  noneDrawn: "No changes to lanes, steps, or arrows.",
  count: (total: number, parts: readonly string[]) => `${total} change${total === 1 ? "" : "s"}: ${parts.join(", ")}.`,
  tally: (n: number, part: "lane" | "step" | "arrow", change: Change) => `${n} ${part}${n === 1 ? "" : "s"} ${change}`,
  lane: (change: Change, alias: string, name: string, oldName?: string) => `${change} lane ${alias} (${change === "changed" ? `${oldName} → ${name}` : name})`,
  step: (change: Change, step: string, aspects: readonly string[]) => `${change} step ${step}${aspects.length > 0 ? ` (${aspects.join("; ")})` : ""}`,
  name: (from: string, to: string) => `name: ${from} → ${to}`,
  shape: (from: string, to: string) => `shape: ${from} → ${to}`,
  /** The lanes of a step before and now, those of a step across lanes written "S+L" */
  lanes: (from: string, to: string) => `${from.includes("+") || to.includes("+") ? "lanes" : "lane"}: ${from} → ${to}`,
  aspect: { note: "note", link: "link", mark: "mark" },
  arrow: (change: Change, arrow: string) => `${change} arrow ${arrow}`,
  other: (d: OtherDiff, step: (id: string) => string) => {
    const quoted = (t: string | undefined): string => `"${t}"`;
    switch (d.topic) {
      case "title":
        return d.change === "changed" ? `title changed: ${quoted(d.old)} → ${quoted(d.new)}` : `title ${d.change}: ${quoted(d.new ?? d.old)}`;
      case "phase":
        return `phase ${d.change}: ${d.name}`;
      case "step-phase":
        return `step ${step(d.name!)} moved from ${d.old === undefined ? "no phase" : `phase ${d.old}`} to ${d.new === undefined ? "no phase" : `phase ${d.new}`}`;
      case "group":
        return d.change === "changed" ? `group changed: ${d.name} (${d.old} → ${d.new})` : `group ${d.change}: ${d.name} (${d.new ?? d.old})`;
      case "legend":
        return `legend ${d.change}: ${d.name}`;
      case "numbered":
        return d.change === "added" ? "steps numbered now" : "steps no longer numbered";
      case "alias":
        return `lane alias changed: ${d.name} (${d.old} → ${d.new})`;
      default:
        return `${d.topic} changed: ${d.old} → ${d.new}`;
    }
  },
};

export type DiffWording = typeof EN;

const JA_CHANGE: Readonly<Record<Change, string>> = { added: "追加", removed: "削除", changed: "変更" };
const JA_PART = { lane: "レーン", step: "ステップ", arrow: "矢印" } as const;

const JA: DiffWording = {
  none: "変更はありません。",
  noneDrawn: "レーン、ステップ、矢印に変更はありません。",
  count: (total, parts) => `変更 ${total} 件：${parts.join("、")}。`,
  tally: (n, part, change) => `${JA_PART[part]}${JA_CHANGE[change]} ${n}`,
  lane: (change, alias, name, oldName) => `レーン${JA_CHANGE[change]}：${alias}（${change === "changed" ? `${oldName} → ${name}` : name}）`,
  step: (change, step, aspects) => `ステップ${JA_CHANGE[change]}：${step}${aspects.length > 0 ? `（${aspects.join("、")}）` : ""}`,
  name: (from, to) => `名前 ${from} → ${to}`,
  shape: (from, to) => `形 ${from} → ${to}`,
  lanes: (from, to) => `レーン ${from} → ${to}`,
  aspect: { note: "注記", link: "リンク", mark: "強調" },
  arrow: (change, arrow) => `矢印${JA_CHANGE[change]}：${arrow}`,
  other: (d, step) => {
    switch (d.topic) {
      case "title":
        return d.change === "changed" ? `タイトル変更：「${d.old}」→「${d.new}」` : `タイトル${JA_CHANGE[d.change]}：「${d.new ?? d.old}」`;
      case "phase":
        return `フェーズ${JA_CHANGE[d.change]}：${d.name}`;
      case "step-phase":
        return `ステップ「${step(d.name!)}」のフェーズ：${d.old ?? "なし"} → ${d.new ?? "なし"}`;
      case "group":
        return d.change === "changed" ? `グループ変更：${d.name}（${d.old} → ${d.new}）` : `グループ${JA_CHANGE[d.change]}：${d.name}（${d.new ?? d.old}）`;
      case "legend":
        return `凡例${JA_CHANGE[d.change]}：${d.name}`;
      case "numbered":
        return d.change === "added" ? "番号付けを追加" : "番号付けを削除";
      case "orientation":
        return `向き変更：${d.old} → ${d.new}`;
      case "alias":
        return `レーンの別名変更：${d.name}（${d.old} → ${d.new}）`;
      default:
        return `モード変更：${d.old} → ${d.new}`;
    }
  },
};

/** The words of the text in a language that the caller has checked */
export const diffWording = (locale: Locale): DiffWording => (locale === "ja" ? JA : EN);
