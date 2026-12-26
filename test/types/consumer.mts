// Compiled by test/typecheck.test.js: the public types as a TypeScript user
// meets them, with markdown-it's real types and a copy of what unified and
// vfile declare, so the plugins' structural types stay assignable to theirs.

import { checkDiagram, checkFixes, layout, locate, parse, render, suggestLaneSwap, type CheckOptions, type LaneSwap, type LayoutOptions, type Mode, type ParseOptions, type SourceLocations } from "../../dist/index.js";
import MarkdownIt from "markdown-it";
import { markdownItSuiren, type MarkdownItLike } from "../../dist/markdown-it.js";
import { remarkSuiren } from "../../dist/remark.js";

// markdown-it with its real types (@types/markdown-it)
const md = new MarkdownIt({ html: true });
md.use(markdownItSuiren);
md.use(markdownItSuiren, { mode: "screen", onError: (e) => e.line });
md.use(markdownItSuiren, () => ({ defaultMode: "overview" as Mode }));
const like: MarkdownItLike = md;

// unified: a transformer gets the tree and a VFile whose message is overloaded
interface Point {
  line: number;
  column: number;
  offset?: number;
}
interface UnistNode {
  type: string;
  position?: { start: Point; end: Point };
}
interface VFile {
  value: string | Uint8Array;
  message(reason: string, options?: { place?: Point } | null): object;
  message(reason: string, parent: UnistNode | null | undefined, origin?: string): object;
  message(reason: string, place: Point | { start: Point; end: Point } | null | undefined, origin?: string): object;
}
type Transformer = (tree: UnistNode, file: VFile) => void;
const transformer: Transformer = remarkSuiren({ mode: "screen" });

const options: LayoutOptions = { mode: "document", defaultMode: "screen", evenRows: true };
render("A = One\nA: x", options);
const places: SourceLocations = locate("A = One\nA: x");
const firstLine: number = places.nodes[0].line + places.lanes[0].column;
layout(parse("A = One\nA: x"), options);

// The messages in Japanese (DD-106): one option of each function
const ja: ParseOptions & CheckOptions = { locale: "ja" };
layout(parse("A = One\nA: x", ja), options);
locate("A = One\nA: x", ja);
const [finding] = checkDiagram("A = One\nA: x", ja);
const titles: string[] = checkFixes("A = One\nA: x", finding, ja).map((fix) => fix.title);
const swap: LaneSwap | null = suggestLaneSwap(parse("A = One\nA: x"), options);
const swapped: readonly string[] | undefined = swap?.order;
checkDiagram("A = One\nA: x", { laneSwap: options });
export { swapped, like, transformer, firstLine, titles };
