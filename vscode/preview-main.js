// The Markdown preview's script (DD-052, DD-055, DD-094), appended by
// prepare.mjs to the code of suiren/interactive, suiren's anchors, and
// zoom.js inside one function: attachInteractions and the zoom's limits and
// helpers are in scope. VS Code's own scroll sync moves the page, using the
// line anchors each diagram carries (lineAnchors); this script marks the
// steps written on the line under the cursor, scrolls a wide diagram
// sideways to them, keeps the lane names above a tall diagram in view while
// the page scrolls past it, and zooms each diagram by itself (buttons above
// it, Ctrl+wheel over it), placing its line anchors again at every zoom.
//
// After an edit VS Code patches the page in place (morphdom): an element stays
// and gets the attributes and children of the new HTML, or stands for another
// diagram from then on. So what is true of the drawing in an element is
// written on the element as an attribute, which a patch takes away with the
// drawing; what outlives an edit is kept in a record of the diagram (recordOf); and events are
// listened to on the page, never on an element of a diagram.
let detachInteractions = attachInteractions(document.body, {});

const style = document.createElement("style");
style.textContent = [
  ".suiren-diagram-block .suiren-cursor .suiren-node { stroke: var(--vscode-focusBorder, #0078d4) !important; stroke-width: 3px !important; }",
  ".suiren-diagram-block .suiren-scroll-header { will-change: transform; }",
  // The zoom buttons, as the .swim preview's (swim.mjs), with a border in high contrast themes
  ".suiren-zoom { display: flex; justify-content: flex-end; gap: 2px; margin-bottom: 4px; }",
  ".suiren-zoom button { font: inherit; font-size: 12px; line-height: 18px; min-width: 28px; padding: 1px 6px; color: var(--vscode-button-secondaryForeground, inherit); background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.2)); border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: 2px; cursor: pointer; }",
  ".suiren-zoom button:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.35)); }",
  '.suiren-zoom button[aria-pressed="true"] { outline: 1px solid var(--vscode-focusBorder, #0078d4); }',
].join("\n");
document.head.appendChild(style);

let marked = [];
/** The cursor's line, to mark its steps again after an update, and the page body it belongs to (another document brings another) */
let cursor = null;
const pageBody = () => document.querySelector(".markdown-body");
/** Marks the steps written on a line (0-based, as VS Code counts), and scrolls a wide diagram to them if `reveal` */
function markLine(line, reveal = true) {
  for (const group of marked) group.classList.remove("suiren-cursor");
  marked = [];
  // VS Code's markdown.preview.markEditorSelection
  if (!document.body.classList.contains("showEditorSelection")) return;
  for (const block of document.querySelectorAll(".suiren-diagram-block[data-suiren-lines]")) {
    let lines;
    try {
      lines = JSON.parse(block.getAttribute("data-suiren-lines"));
    } catch {
      continue;
    }
    const ids = lines[String(line)] ?? [];
    if (ids.length === 0) continue;
    const groups = [...block.querySelectorAll(".suiren-node-group")].filter((g) => ids.includes(g.getAttribute("data-id")));
    for (const group of groups) group.classList.add("suiren-cursor");
    marked.push(...groups);
    // Sideways only: the page itself belongs to VS Code's scroll sync
    const box = block.querySelector(".suiren-scroll");
    if (reveal && box && groups.length > 0) {
      const b = box.getBoundingClientRect();
      const g = groups[0].getBoundingClientRect();
      if (g.left < b.left || g.right > b.right) box.scrollLeft += g.left - b.left - (b.width - g.width) / 2;
    }
  }
}

/** Keeps the lane names of a tall diagram at the top while the page scrolls past it */
function stickLaneNames() {
  for (const box of document.querySelectorAll(".suiren-diagram-block[data-suiren-lines] > .suiren-scroll")) {
    const header = box.querySelector(".suiren-scroll-header");
    // Horizontal lanes keep their names at the left, in the box's own sideways scroll
    if (!header || box.querySelector('svg[data-orientation="horizontal"]')) continue;
    // A title above the lane names scrolls away first (DD-081)
    const title = box.querySelector(".suiren-scroll-title")?.offsetHeight ?? 0;
    const r = box.getBoundingClientRect();
    const shift = Math.max(0, Math.min(-r.top - title, r.height - title - header.offsetHeight));
    header.style.transform = shift > 0 ? `translateY(${shift}px)` : "";
  }
}

// Zoom (DD-094): each diagram by itself, as the .swim preview zooms (DD-056)
/** Space markdown.ts leaves between the lane names and an anchored row (its ANCHOR_MARGIN): it does not scale */
const ANCHOR_MARGIN = 8;
/**
 * What each diagram keeps across edits, while the page lives: its zoom (a
 * scale, or "fit" or "width") and how far it is scrolled sideways, with the
 * id of its body SVG and its words when last seen, by which the next page
 * knows it again. Those seen last are at the end.
 */
let records = [];
let recordCount = 0;
/** How many of the last records are the diagrams on the page, in its order */
let shownCount = 0;
/** On a block that has its buttons: the number of its record. Taken away by an update, as DRAWN is */
const RECORD = "data-suiren-record";
/** On a block that has its buttons: the scale its elements are drawn at. An update of the page takes it away */
const DRAWN = "data-suiren-drawn";
/** On a line anchor: where markdown.ts put it, at 100% and without the buttons. Taken away likewise */
const ANCHOR_TOP = "data-suiren-top";

const diagramBlocks = () => [...document.querySelectorAll(".suiren-diagram-block[data-suiren-lines]")];
const scrollBox = (block) => block.querySelector(":scope > .suiren-scroll");
const recordOf = (block) => records.find((r) => String(r.number) === block.getAttribute(RECORD));
/** A diagram's id, made from its name (or its place in the document, without one), and its words: what is written in its body and the ids of its steps (a patch can leave another diagram's title above them) */
const idOf = (block) => block.querySelector(".suiren-scroll-body > svg")?.id ?? "";
const wordsIn = (block) => JSON.stringify([...block.querySelectorAll(".suiren-scroll-body text, .suiren-scroll-body [data-id]")].map((e) => (e.localName === "text" ? e.textContent : e.getAttribute("data-id"))));
const drawnAt = (block) => Number(block.getAttribute(DRAWN) ?? 1);

/**
 * Gives each new drawing the record of its diagram. One without a name has
 * its place in its id, which a diagram added or removed ahead changes, so
 * its words count before its id: first both the same (an id that ends in a
 * number may be another's now), then the words (equal diagrams in their
 * order, those of the page before first), then the id (one that was edited).
 */
function recognize(fresh) {
  const free = new Set(records);
  for (const block of diagramBlocks()) if (!fresh.includes(block)) free.delete(recordOf(block));
  let left = fresh.map((block) => ({ block, id: idOf(block), words: wordsIn(block) }));
  const last = new Set(records.slice(records.length - shownCount));
  const take = (find) => {
    left = left.filter((d) => {
      const record = find(d, [...free]);
      if (!record) return true;
      free.delete(record);
      Object.assign(record, { id: d.id, words: d.words });
      d.block.setAttribute(RECORD, String(record.number));
      return false;
    });
  };
  take((d, all) => all.find((r) => r.id === d.id && r.words === d.words && !/-\d+$/.test(d.id)));
  take((d, all) => all.find((r) => r.words === d.words && last.has(r)) ?? all.find((r) => r.words === d.words));
  take((d, all) => all.filter((r) => r.id === d.id).at(-1));
  take(() => {
    records.push({ number: ++recordCount, zoom: 1, left: 0 });
    return records.at(-1);
  });
  // Those of the page to the end, in its order; of the others the last hundred, since every edit may leave one
  const shown = diagramBlocks().map(recordOf).filter(Boolean);
  shownCount = shown.length;
  records = [...records.filter((r) => !shown.includes(r)).slice(-100), ...shown];
}

/** The scale of a zoom: a number, or what fits the column ("width") or also the view's height ("fit"), never above 100% */
function scaleOf(block, zoom) {
  if (typeof zoom === "number") return zoom;
  const box = scrollBox(block);
  const size = naturalSize(box);
  if (!size) return 1;
  const width = box.clientWidth / size.width;
  const bar = block.querySelector(":scope > .suiren-zoom")?.offsetHeight ?? 0;
  return clampZoom(Math.min(1, zoom === "fit" ? Math.min(width, (window.innerHeight - bar) / size.height) : width));
}

/**
 * Places the line anchors for a scale: VS Code's scroll sync reads where
 * they are whenever it scrolls, so a step's row keeps landing just below the
 * lane names. markdown.ts put each at (row - lane names) - margin; the
 * drawing scales, the margin does not. An anchor at 0 marks the top of the
 * drawing (a title's line) and stays there.
 */
function placeAnchors(block, scale) {
  const offset = scrollBox(block).offsetTop;
  for (const anchor of block.querySelectorAll(":scope > .suiren-line-anchor")) {
    if (!anchor.hasAttribute(ANCHOR_TOP)) anchor.setAttribute(ANCHOR_TOP, String(parseFloat(anchor.style.top) || 0));
    const base = Number(anchor.getAttribute(ANCHOR_TOP));
    const at = base === 0 ? 0 : Math.max(0, Math.round((base + ANCHOR_MARGIN) * scale - ANCHOR_MARGIN));
    anchor.style.top = `${offset + at}px`;
  }
}

/** The words of a diagram's buttons: those of its accessible text (the editor's language) */
const wordsOf = (block) => (block.querySelector("svg[lang]")?.getAttribute("lang") ?? "").startsWith("ja") ? ZOOM_WORDS.ja : ZOOM_WORDS.en;

/** Puts the zoom buttons above a diagram, as the .swim preview has them */
function addButtons(block) {
  const words = wordsOf(block);
  const bar = document.createElement("div");
  bar.className = "suiren-zoom";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", words.bar);
  for (const [action, text, title] of [["out", "\u2212", words.out], ["reset", "100%", words.reset], ["in", "+", words.in], ["fit", words.fit, words.fitTitle], ["width", words.width, words.widthTitle]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("data-zoom", action);
    button.title = title;
    button.setAttribute("aria-label", title);
    button.textContent = text;
    if (action === "fit" || action === "width") button.setAttribute("aria-pressed", "false");
    bar.appendChild(button);
  }
  block.insertBefore(bar, block.firstChild);
}

/** Draws a diagram at a scale: its SVGs, its line anchors, and what its buttons show */
function drawScale(block, zoom, scale) {
  drawBoxAt(scrollBox(block), scale);
  block.setAttribute(DRAWN, String(scale));
  placeAnchors(block, scale);
  const bar = block.querySelector(":scope > .suiren-zoom");
  if (!bar) return;
  bar.querySelector('[data-zoom="reset"]').textContent = `${Math.round(scale * 100)}%`;
  for (const mode of ["fit", "width"]) bar.querySelector(`[data-zoom="${mode}"]`).setAttribute("aria-pressed", String(zoom === mode));
}

/** Scrolls a diagram sideways, and remembers it */
function scrollSideways(block, left) {
  const box = scrollBox(block);
  box.scrollLeft = Math.max(0, left);
  const record = recordOf(block);
  if (record) record.left = box.scrollLeft;
}

/**
 * Draws a diagram at its zoom, keeping the point under the pointer in place
 * (the page scrolls by what grew above it; VS Code's sync then gives the
 * editor the lines in view, through the anchors placed first), or, from the
 * buttons, the middle of the box sideways and the buttons where they are.
 */
function drawBlock(block, zoom, at = null) {
  const box = scrollBox(block);
  if (!box) return;
  const next = clampZoom(scaleOf(block, zoom));
  const k = next / drawnAt(block);
  const r = box.getBoundingClientRect();
  const fx = at ? at.x - r.left : box.clientWidth / 2;
  const left = (box.scrollLeft + fx) * k - fx;
  drawScale(block, zoom, next);
  scrollSideways(block, left);
  if (at && k !== 1) window.scrollBy(0, (at.y - r.top) * (k - 1));
  stickLaneNames();
}

function setZoom(block, zoom, at = null) {
  const record = recordOf(block);
  if (record) record.zoom = zoom;
  drawBlock(block, zoom, at);
}

/** The buttons: "in", "out", "reset", "fit", "width" */
function zoomAction(block, action) {
  const scale = drawnAt(block);
  if (action === "in") setZoom(block, Math.min(ZOOM_MAX, scale * ZOOM_STEP));
  else if (action === "out") setZoom(block, Math.max(ZOOM_MIN, scale / ZOOM_STEP));
  else if (action === "reset") setZoom(block, 1);
  else if (action === "fit" || action === "width") setZoom(block, action);
}

/**
 * Gives the diagrams that do not have them (the first ones, those an edit
 * brought, and those whose elements an edit patched) their buttons, their
 * zoom, and their place sideways, and marks the cursor's steps again. The
 * sizes come first, before anything asks for the layout: laid out at 100% in
 * between, a page shorter than before would lose its place.
 */
function refresh() {
  const fresh = diagramBlocks().filter((block) => !block.hasAttribute(DRAWN) && scrollBox(block));
  if (fresh.length === 0) return;
  recognize(fresh);
  const zoomOf = (block) => recordOf(block).zoom;
  for (const block of fresh) {
    addButtons(block);
    if (typeof zoomOf(block) === "number") drawBoxAt(scrollBox(block), zoomOf(block));
  }
  for (const block of fresh) {
    drawScale(block, zoomOf(block), clampZoom(scaleOf(block, zoomOf(block))));
    scrollSideways(block, recordOf(block).left);
  }
  if (cursor && cursor.body === pageBody()) markLine(cursor.line, false);
  // The steps are numbered anew: forget the way the keyboard took through the old drawing
  detachInteractions();
  detachInteractions = attachInteractions(document.body, {});
  stickLaneNames();
}

document.addEventListener("click", (event) => {
  const button = event.target.closest?.(".suiren-zoom > [data-zoom]");
  const block = button?.closest(".suiren-diagram-block[data-suiren-lines]");
  if (block) zoomAction(block, button.getAttribute("data-zoom"));
});
document.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    const block = event.target.closest?.(".suiren-diagram-block[data-suiren-lines]");
    if (!block || !scrollBox(block)?.contains(event.target)) return;
    event.preventDefault();
    const factor = Math.min(2, Math.max(0.5, Math.exp(-event.deltaY * 0.0015)));
    setZoom(block, clampZoom(drawnAt(block) * factor), { x: event.clientX, y: event.clientY });
  },
  { passive: false }
);
// Where a diagram is scrolled sideways (the event does not bubble)
document.addEventListener(
  "scroll",
  (event) => {
    const block = event.target.closest?.(".suiren-diagram-block[data-suiren-lines]");
    const record = block?.hasAttribute(DRAWN) && event.target === scrollBox(block) ? recordOf(block) : undefined;
    if (record) record.left = event.target.scrollLeft;
  },
  { capture: true, passive: true }
);
// VS Code says when it has updated the page, in the same task: before the page is painted
window.addEventListener("vscode.markdown.updateContent", refresh);
// and it adds the first content after this script has run
let refreshing = false;
new MutationObserver(() => {
  if (refreshing) return;
  refreshing = true;
  queueMicrotask(() => {
    refreshing = false;
    refresh();
  });
}).observe(document.body, { childList: true, subtree: true });

window.addEventListener("scroll", stickLaneNames, { passive: true });
window.addEventListener("resize", () => {
  for (const block of diagramBlocks()) {
    const zoom = recordOf(block)?.zoom;
    if (zoom === "fit" || zoom === "width") drawBlock(block, zoom);
  }
  stickLaneNames();
});
window.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "onDidChangeTextEditorSelection" && typeof data.line === "number") {
    cursor = { line: Math.floor(data.line), body: pageBody() };
    markLine(cursor.line);
  }
  // An update of the page can move the diagrams
  setTimeout(stickLaneNames, 0);
});
refresh();
stickLaneNames();
