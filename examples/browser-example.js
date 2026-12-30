// The browser example (examples/browser-example.html), also the playground on
// GitHub Pages (DD-122): an editor beside the drawing, entirely in the
// browser. It reads nothing but what its reader types, pastes, or picks, and sends
// nothing anywhere; the page's Content-Security-Policy enforces that.

import { parse, layout, renderLayout, scrollableHtml } from "../dist/index.js";
import { attachInteractions } from "../dist/interactive.js";
import { SAMPLES } from "./browser-samples.js";
import { GUIDE } from "./browser-guide.js";
import { diagramFromPaste, promptForAi } from "./browser-ai.js";
import { countOf, differenceOf, findingsOf, placeInText, problemText } from "./browser-check.js";
import { PAIR } from "./browser-pair.js";

const $ = (id) => document.getElementById(id);
/** What stands under a drawing until something in it is clicked */
const SELECTION_HINT = $("selection").textContent;
/**
 * What each view shows: the whole SVG of its last good drawing, for the
 * downloads, the markup of the preview, and the lanes, alias to name
 */
const views = {
  draw: { svg: "", preview: "", lanes: new Map() },
  compare: { svg: "", preview: "", lanes: new Map() },
};
/** The view that the switch shows */
let view = "draw";
/** Whether the comparison was opened before: the first time it takes the editor's text */
let compared = false;
/** What suiren says about the editor's text: the message of the error box, or "" */
let problem = "";
/** The timer that draws a moment after the typing stops */
let typing;
/** The timer that tells the count of the check once the typing rests */
let telling;

/** The options of a drawing, as the page's controls say */
function drawingOptions() {
  return {
    theme: $("theme").value,
    laneOrder: $("laneOrder").checked ? "auto" : "source",
    uniform: $("uniform").checked,
    packedGroups: $("side").checked ? "side" : "stack",
    // Unchecked: whatever the source's "swimlane" line says
    ...($("horizontal").checked ? { orientation: "horizontal" } : {}),
    // Fit the preview's width, without its border and padding: wrap text narrower before scrolling
    ...($("fit").checked ? { maxWidth: Math.max(1, $("diagram").parentElement.clientWidth - 26) } : {}),
    title: "Swimlane diagram",
    interactive: true,
  };
}

/** Shows a message in an error box and marks its text field, or takes both away for "" */
function showProblem(box, field, message) {
  $(box).textContent = message;
  $(box).hidden = message === "";
  if (field === null) return;
  if (message === "") $(field).removeAttribute("aria-invalid");
  else $(field).setAttribute("aria-invalid", "true");
}

/** Keeps a good drawing as what its view shows, and shows it */
function show(name, drawn) {
  views[name] = drawn;
  $("diagram").innerHTML = drawn.preview;
  for (const id of ["diagram", "selection"]) $(id).hidden = drawn.svg === "";
  for (const id of ["downloadSvg", "downloadPng", "printPdf"]) $(id).disabled = drawn.svg === "";
}

const laneNames = (parsed) => parsed.lanes.map((lane) => [lane.alias, lane.displayName]);

function renderDiagram() {
  clearTimeout(typing);
  if (view === "compare") {
    renderDifference();
    return;
  }
  try {
    const options = drawingOptions();
    // Lay out once: the whole SVG for downloads, and a scroll box with
    // sticky lane names for the preview (DD-037)
    const parsed = parse($("source").value);
    const result = layout(parsed, options);
    show("draw", {
      svg: renderLayout(result, options),
      preview: scrollableHtml(result, { ...options, maxHeight: "75vh" }),
      lanes: new Map(laneNames(parsed)),
    });
    problem = "";
    showProblem("error", "source", "");
    showFindings(findingsOf($("source").value));
  } catch (e) {
    // The last good drawing stays below the message
    problem = problemText(e);
    showProblem("error", "source", problem + (views.draw.svg ? "\nThe drawing below is the last one without errors." : ""));
    showFindings(null);
  }
}

/** Draws again a moment after the reader stops typing */
function renderSoon() {
  clearTimeout(typing);
  typing = setTimeout(renderDiagram, 300);
}

// The check as you type (DD-159): the lines of `suiren check`

/** Lists the findings under the editor; null while the text cannot be drawn, when the error box speaks alone */
function showFindings(findings) {
  $("check").hidden = findings === null;
  const count = findings === null ? "" : `Check: ${countOf(findings)}`;
  $("checkCount").textContent = count;
  $("findings").hidden = !findings?.length;
  $("findings").replaceChildren(...(findings ?? []).map((finding) => {
    const row = document.createElement(finding.line ? "button" : "span");
    const part = (className, textContent) => Object.assign(document.createElement("span"), { className, textContent });
    row.append(part("place", finding.place), part(finding.severity, `${finding.severity}: `), finding.message);
    if (finding.line) row.addEventListener("click", () => goTo(finding.line, finding.column));
    const item = document.createElement("li");
    item.append(row);
    return item;
  }));
  // For screen readers: once the typing rests, and only a count that is new
  clearTimeout(telling);
  telling = setTimeout(() => {
    if ($("checkSaid").textContent !== count) $("checkSaid").textContent = count;
  }, 1200);
}

/**
 * Puts the cursor of the editor at a place, with the rest of its line
 * selected after it (the whole line where nothing follows), in view.
 */
function goTo(line, column) {
  const editor = $("source");
  const { start, at, end } = placeInText(editor.value, line, column);
  editor.focus();
  editor.setSelectionRange(at < end ? at : start, end, "backward");
  // A text field does not say where a line stands: a copy of the text before it, wrapped alike, does
  const style = getComputedStyle(editor);
  const copy = document.createElement("div");
  for (const name of ["font", "letterSpacing", "tabSize", "paddingLeft", "paddingRight", "overflowWrap"]) copy.style[name] = style[name];
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", boxSizing: "border-box", width: `${editor.clientWidth}px` });
  copy.textContent = `${editor.value.slice(0, start)}|`;
  document.body.append(copy);
  editor.scrollTop = copy.offsetHeight - editor.clientHeight / 2;
  copy.remove();
}

// The difference of two versions (DD-159): the drawing and the words of `suiren diff`

function renderDifference() {
  const [before, after] = [$("before").value, $("after").value];
  // A box still to be filled is no error
  const waiting = before.trim() === "" || after.trim() === "";
  $("empty").hidden = !waiting;
  const difference = waiting ? { svg: "", words: "", problems: [] } : differenceOf(before, after, { options: drawingOptions() });
  if (difference.problems.length === 0) {
    const lanes = waiting ? [] : [before, after].flatMap((source) => laneNames(parse(source)));
    show("compare", { svg: difference.svg, preview: difference.svg, lanes: new Map(lanes) });
    $("changes").replaceChildren(...difference.words.split("\n").map((line) => Object.assign(document.createElement("li"), { textContent: line })));
  }
  $("changesPart").hidden = views.compare.svg === "";
  const kept = views.compare.svg ? "\nThe difference shown is the last one without errors." : "";
  const said = (box) => {
    const found = difference.problems.find((p) => p.box === box);
    return found ? found.text + kept : "";
  };
  showProblem("beforeError", "before", said("before"));
  showProblem("afterError", "after", said("after"));
  showProblem("error", null, said(null));
}

/** Turns the page to "draw" or "compare"; each keeps its texts and its last good drawing */
function setView(name) {
  // What was typed a moment ago belongs to the view that is left
  renderDiagram();
  if (name === "compare" && !compared) {
    compared = true;
    $("after").value = $("source").value;
    $("after").lang = $("source").lang;
  }
  view = name;
  const comparing = name === "compare";
  $("drawInput").hidden = comparing;
  $("compareInput").hidden = !comparing;
  $("changesPart").hidden = true;
  $("empty").hidden = true;
  $("shownTitle").textContent = comparing ? "Difference" : "Diagram";
  $("selection").textContent = SELECTION_HINT;
  showProblem("error", null, "");
  show(name, views[name]);
  renderDiagram();
}

function loadPair() {
  for (const box of ["before", "after"]) {
    $(box).value = PAIR[box];
    $(box).lang = "en";
  }
  renderDiagram();
}

/** Reads a chosen file into its box, in the page */
async function readFile(box) {
  const input = $(`${box}File`);
  const [file] = input.files;
  if (!file) return;
  try {
    const text = await file.text();
    $(box).value = text;
    $(box).removeAttribute("lang");
    renderDiagram();
  } catch {
    showProblem(`${box}Error`, null, `The file "${file.name}" cannot be read.`);
  }
  // The same file can be chosen again after a change
  input.value = "";
}

function showSample(id) {
  const sample = SAMPLES.find((s) => s.id === id) ?? SAMPLES[0];
  $("source").value = sample.source;
  $("source").lang = sample.lang;
  $("status").textContent = "";
  renderDiagram();
}

// The way through an AI assistant (DD-158): the clipboard carries the text
// there and the answer back; the page itself still sends nothing

async function copyForAi() {
  const withDiagram = $("withDiagram").checked && $("source").value.trim() !== "";
  // An error typed a moment ago belongs to the text
  if (withDiagram) renderDiagram();
  const text = promptForAi({ guide: GUIDE, ...(withDiagram ? { source: $("source").value, problem } : {}) });
  // Emptied first, so that the same words are announced again
  $("status").textContent = "";
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // No permission, or no clipboard (an old browser, a page without https)
    $("copyBox").hidden = false;
    $("copyText").value = text;
    $("copyText").focus();
    $("copyText").select();
    $("status").textContent = "Not copied: the browser did not allow it. Copy the text below by hand, paste it into an AI assistant, and add what you want at its end. Then paste the answer into the editor.";
    return;
  }
  $("copyBox").hidden = true;
  const what = !withDiagram ? "the guide" : problem ? "the guide, your diagram, and its error" : "the guide and your diagram";
  $("status").textContent = `Copied: ${what}. Paste it into an AI assistant and add what you want at its end. Then paste the answer into the editor.`;
}

/**
 * An answer pasted into the editor: the diagram in it takes the place of the
 * whole text, inserted as typing so that the browser's undo brings the old
 * text back (setting the value would empty the undo history). Any other
 * paste, or a browser that cannot insert so, is left to the browser.
 */
function pasteAnswer(event) {
  const diagram = diagramFromPaste(event.clipboardData?.getData("text/plain") ?? "");
  if (diagram === null) return;
  const editor = $("source");
  const { selectionStart, selectionEnd } = editor;
  editor.select();
  if (!document.execCommand("insertText", false, diagram)) {
    editor.setSelectionRange(selectionStart, selectionEnd);
    return;
  }
  event.preventDefault();
  $("status").textContent = "The diagram was taken out of the pasted answer and replaced the text. Undo (Ctrl+Z, Cmd+Z on a Mac) brings the old text back.";
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The name of a download: that of the drawing or of the difference */
const fileName = (type) => `${view === "compare" ? "swimlane-diff" : "swimlane"}.${type}`;

// PNG: draw the SVG on a canvas at twice its size (zero dependencies)
async function downloadPng() {
  const { svg: currentSvg } = views[view];
  const name = fileName("png");
  if (!currentSvg) return;
  const svg = new DOMParser().parseFromString(currentSvg, "image/svg+xml").documentElement;
  const width = Number(svg.getAttribute("width"));
  const height = Number(svg.getAttribute("height"));
  const scale = 2;
  const url = URL.createObjectURL(new Blob([currentSvg], { type: "image/svg+xml" }));
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = url;
  });
  const canvas = Object.assign(document.createElement("canvas"), {
    width: width * scale,
    height: height * scale,
  });
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);
  URL.revokeObjectURL(url);
  canvas.toBlob((blob) => download(blob, name), "image/png");
}

// PDF: open the SVG alone and use the browser's print dialog ("Save as PDF");
// the new window inherits this page's policy
function printPdf() {
  const { svg: currentSvg } = views[view];
  if (!currentSvg) return;
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Swimlane diagram</title>
    <style>@page { size: auto; margin: 10mm; } body { margin: 0; } svg { max-width: 100%; height: auto; }</style>
    </head><body>${currentSvg}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
}

// Report clicked steps and arrows (the listeners stay on the container,
// so they keep working after each re-render)
attachInteractions($("diagram"), {
  onNodeClick: (node, event) => {
    const lane = views[view].lanes.get(node.lane) ?? node.lane;
    $("selection").textContent = `Step: ${node.label} (lane: ${lane})` + (node.link ? `, links to ${node.link}` : "");
    if (node.link) event.preventDefault();
  },
  onEdgeClick: (edge) => {
    $("selection").textContent = `Arrow: ${edge.from} → ${edge.to}` + (edge.label ? ` (${edge.label})` : "");
  },
});

for (const sample of SAMPLES) {
  const option = Object.assign(document.createElement("option"), { value: sample.id, textContent: sample.name });
  option.lang = sample.lang;
  $("sample").append(option);
}
$("sample").addEventListener("change", () => showSample($("sample").value));
$("source").addEventListener("input", () => {
  $("status").textContent = "";
  renderSoon();
});
$("source").addEventListener("paste", pasteAnswer);
$("copyForAi").addEventListener("click", copyForAi);
$("closeCopyBox").addEventListener("click", () => {
  $("copyBox").hidden = true;
  $("status").textContent = "";
  $("copyForAi").focus();
});
$("render").addEventListener("click", renderDiagram);
for (const name of Object.keys(views)) {
  $(name === "draw" ? "viewDraw" : "viewCompare").addEventListener("change", () => setView(name));
}
$("loadPair").addEventListener("click", loadPair);
for (const [box, button] of [["before", "chooseBefore"], ["after", "chooseAfter"]]) {
  $(box).addEventListener("input", renderSoon);
  $(button).addEventListener("click", () => $(`${box}File`).click());
  $(`${box}File`).addEventListener("change", () => readFile(box));
}
for (const id of ["theme", "laneOrder", "uniform", "side", "horizontal", "fit"]) {
  $(id).addEventListener("change", renderDiagram);
}
$("downloadSvg").addEventListener("click", () => {
  const { svg } = views[view];
  if (svg) download(new Blob([svg], { type: "image/svg+xml" }), fileName("svg"));
});
$("downloadPng").addEventListener("click", downloadPng);
$("printPdf").addEventListener("click", printPdf);

showSample(SAMPLES[0].id);
