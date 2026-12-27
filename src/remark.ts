/**
 * remark plugin (DD-050): turns ```swimlane code blocks into diagrams in the
 * Markdown syntax tree, for static sites built on unified (Astro, Gatsby,
 * Next.js with MDX or remark, ...).
 *
 * No runtime dependency: the plugin walks the tree itself and replaces
 * `code` nodes with `html` nodes; the tree is described here by the few
 * members it needs.
 */

import { NAME_PATTERN, diagramErrorText, drawFree, frontMatterLines, swimlaneHtml } from "./markdown.js";
import type { MarkdownPluginOptions, PageIds } from "./markdown.js";
import { checkPageOptions, stated } from "./options.js";
import { sourceLines } from "./helpers.js";

/** A node of a Markdown syntax tree (mdast), as far as the plugin reads it. */
export interface MdastNode {
  type: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  children?: MdastNode[];
  position?: { readonly start: { readonly line: number; readonly column: number } };
}

/** The parts of a virtual file (vfile) the plugin uses to report errors. */
export interface VFileLike {
  /** The document's text, which gives an error in an indented block the column of the document (DD-093) */
  readonly value?: unknown;
  // Method syntax: vfile's overloads take more kinds of places than this one
  message?(reason: string, place?: { readonly line: number; readonly column: number }): unknown;
}

/**
 * Makes a transformer that replaces swimlane code blocks
 * (```` ```swimlane [NAME] ````) with inline SVG in a scroll box whose lane
 * names stay in view, as `renderMarkdown` does. A block with an error shows
 * the error and its source, and the error is also reported on the file as
 * a warning (and to `onError`). Unnamed blocks are numbered per document
 * (`diagram-1`, ...) for their IDs, and a block whose name or ids an earlier
 * one has gets `NAME-2`, ... in them; pass `idPrefix` when several documents
 * share one page.
 *
 * The diagrams are raw HTML nodes: when converting to HTML with
 * remark-rehype, pass `allowDangerousHtml: true` and add rehype-raw (or
 * `allowDangerousHtml` in rehype-stringify).
 *
 * @param options - Layout and render options for every diagram, the name prefix, and an error callback
 * @returns A unified transformer
 * @throws RangeError for invalid option values
 *
 * @example
 * ```typescript
 * import { unified } from "unified";
 * import remarkParse from "remark-parse";
 * import remarkRehype from "remark-rehype";
 * import rehypeRaw from "rehype-raw";
 * import rehypeStringify from "rehype-stringify";
 * import { remarkSuiren } from "suiren/remark";
 *
 * const html = String(await unified()
 *   .use(remarkParse)
 *   .use(remarkSuiren, { mode: "screen" })
 *   .use(remarkRehype, { allowDangerousHtml: true })
 *   .use(rehypeRaw)
 *   .use(rehypeStringify)
 *   .process(source));
 * ```
 */
export function remarkSuiren(options: MarkdownPluginOptions = {}): (tree: MdastNode, file?: VFileLike) => void {
  options = stated(options);
  checkPageOptions(options);
  const { onError, namePrefix = "diagram", ...renderOptions } = options;
  return (tree, file) => {
    let unnamed = 0;
    const used: PageIds = { names: new Set(), ids: new Set() };
    const value = file?.value;
    const markdown = typeof value === "string" ? value : value instanceof Uint8Array ? new TextDecoder().decode(value) : undefined;
    const front = markdown === undefined ? 0 : frontMatterLines(sourceLines(markdown));
    const visit = (node: MdastNode): void => {
      const children = node.children;
      if (!children) return;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        // A block in front matter is no diagram (known only with the file's text and the node's place)
        if (child.type === "code" && child.lang === "swimlane" && !(child.position && child.position.start.line <= front)) {
          const word = (child.meta ?? "").trim().split(/\s+/)[0];
          const name = NAME_PATTERN.test(word) ? word : `${namePrefix}-${++unnamed}`;
          const draw = (idName: string) =>
            swimlaneHtml(child.value ?? "", { ...renderOptions, name, startLine: child.position?.start.line ?? 1 }, child.position ? markdown : undefined, idName);
          const { html, error } = drawFree(name, used, draw, (drawn) => drawn.html);
          if (error) {
            onError?.(error);
            file?.message?.(diagramErrorText(error, options.locale), { line: error.line, column: error.column ?? 1 });
          }
          children[i] = { type: "html", value: html, ...(child.position ? { position: child.position } : {}) };
        } else {
          visit(child);
        }
      }
    };
    visit(tree);
  };
}

export default remarkSuiren;
