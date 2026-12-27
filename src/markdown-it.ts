/**
 * markdown-it plugin (DD-050): renders ```swimlane code blocks as diagrams
 * while markdown-it renders the rest of the document, so static sites built
 * with markdown-it (VitePress, Eleventy, Docusaurus with markdown-it, ...)
 * need no separate CLI step.
 *
 * No runtime dependency: the plugin only uses markdown-it's renderer rules,
 * described here by the few members it needs.
 */

import { NAME_PATTERN, drawFree, frontMatterLines, swimlaneHtml } from "./markdown.js";
import type { MarkdownPluginOptions, PageIds } from "./markdown.js";
import { escapeXml, sourceLines } from "./helpers.js";
import { checkPageOptions, stated } from "./options.js";

/** The parts of a markdown-it token the plugin reads. */
export interface MarkdownItToken {
  readonly info: string;
  readonly content: string;
  /** 0-indexed first and last line of the block in the source */
  readonly map: readonly [number, number] | null;
  /** Attributes other plugins set on the block (VS Code: `data-line` for scroll sync) */
  readonly attrs?: readonly (readonly [string, string])[] | null;
}

/** A markdown-it renderer rule. */
export type MarkdownItRule = (tokens: MarkdownItToken[], index: number, options: unknown, env: unknown, self: unknown) => string;

/** The parts of a markdown-it instance the plugin uses. */
export interface MarkdownItLike {
  readonly renderer: { rules: { fence?: MarkdownItRule } };
  /**
   * The core rules, where the plugin keeps the source of each document, so
   * an error in a block of a list item or a quote has the column of the
   * document (DD-093); without them, the column of the block's source
   */
  readonly core?: {
    readonly ruler: {
      // Method syntax: markdown-it's own rule takes its full state
      push(name: string, rule: (state: { readonly src: string; readonly tokens: readonly unknown[] }) => void): void;
    };
  };
}

/**
 * Renders swimlane code blocks (```` ```swimlane [NAME] ````) as inline SVG
 * in a scroll box whose lane names stay in view, as `renderMarkdown` does;
 * other code blocks are left to markdown-it. A block with an error shows
 * the error and its source. Unnamed blocks are numbered per rendered
 * document (`diagram-1`, ...) for their IDs, and a block whose name or ids an
 * earlier one has gets `NAME-2`, ... in them; pass `idPrefix` when several
 * documents share one page.
 *
 * Attributes that other plugins put on the block (for example `data-line`,
 * which VS Code's preview uses to keep the editor and the preview in step)
 * go on the diagram's wrapper, or on the error message.
 *
 * @param md - A markdown-it instance
 * @param options - Layout and render options for every diagram, the name prefix, and an error
 *   callback; or a function that returns them, called for every block, so an editor can change
 *   settings without building a new parser
 * @throws RangeError for invalid option values: when the plugin is added, or, for a function, when a block is drawn
 *
 * @example
 * ```typescript
 * import MarkdownIt from "markdown-it";
 * import { markdownItSuiren } from "suiren/markdown-it";
 *
 * const md = new MarkdownIt({ html: true }).use(markdownItSuiren, { mode: "screen" });
 * const html = md.render(source);
 * ```
 */
export function markdownItSuiren(
  md: MarkdownItLike,
  options: MarkdownPluginOptions | (() => MarkdownPluginOptions) = {}
): void {
  // Settings given as a function are read, and checked, for every block
  if (typeof options !== "function") checkPageOptions(stated(options));
  const fallback = md.renderer.rules.fence;
  /** The source of each document and the lines of its front matter, by the tokens markdown-it renders from it */
  const sources = new WeakMap<object, { readonly src: string; readonly front: number }>();
  md.core?.ruler.push("suiren_source", (state) => {
    sources.set(state.tokens, { src: state.src, front: frontMatterLines(sourceLines(state.src)) });
  });
  /** Unnamed blocks so far, per rendered document (its env object) */
  const unnamed = new WeakMap<object, number>();
  /** What the ids of earlier blocks have taken, per rendered document */
  const taken = new WeakMap<object, PageIds>();
  md.renderer.rules.fence = (tokens, index, mdOptions, env, self) => {
    const token = tokens[index];
    const words = token.info.trim().split(/\s+/);
    // A fence in front matter is no diagram: it stays as markdown-it renders any code
    const inFront = token.map !== null && token.map[0] < (sources.get(tokens)?.front ?? 0);
    if (words[0] !== "swimlane" || inFront) {
      if (fallback) return fallback(tokens, index, mdOptions, env, self);
      return `<pre><code>${escapeXml(token.content)}</code></pre>\n`;
    }
    const given = stated(typeof options === "function" ? options() : options);
    if (typeof options === "function") checkPageOptions(given);
    const { onError, namePrefix = "diagram", ...renderOptions } = given;
    let name = words[1] !== undefined && NAME_PATTERN.test(words[1]) ? words[1] : undefined;
    // markdown-it passes one env object through a whole render call
    const key = typeof env === "object" && env !== null ? env : {};
    if (!name) {
      const n = (unnamed.get(key) ?? 0) + 1;
      unnamed.set(key, n);
      name = `${namePrefix}-${n}`;
    }
    const used = taken.get(key) ?? { names: new Set<string>(), ids: new Set<string>() };
    taken.set(key, used);
    const content = token.content.replace(/\n$/, "");
    const draw = (idName: string) => swimlaneHtml(content, {
      ...renderOptions,
      name,
      startLine: token.map ? token.map[0] + 1 : 1,
      // Line anchors take the block's classes (VS Code: "code-line"), so the preview's scroll sync finds them (DD-055)
      anchorClass: (token.attrs ?? []).filter(([k]) => k === "class").map(([, v]) => v).join(" "),
    }, token.map ? sources.get(tokens)?.src : undefined, idName);
    const { html, error } = drawFree(name, used, draw, (drawn) => drawn.html);
    if (error) onError?.(error);
    return withAttributes(html, token.attrs ?? []);
  };
}

/**
 * Puts a block's attributes on the first element of its HTML; classes are
 * added to the element's own.
 */
function withAttributes(html: string, attrs: readonly (readonly [string, string])[]): string {
  if (attrs.length === 0) return html;
  return html.replace(/^<(\w+) class="([^"]*)"/, (_, tag: string, own: string) => {
    const classes = [own, ...attrs.filter(([k]) => k === "class").map(([, v]) => v)].join(" ");
    const rest = attrs
      .filter(([k]) => k !== "class" && /^[A-Za-z_:][-A-Za-z0-9_:.]*$/.test(k))
      .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
      .join("");
    return `<${tag} class="${escapeXml(classes)}"${rest}`;
  });
}

export default markdownItSuiren;
