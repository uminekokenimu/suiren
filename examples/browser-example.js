// The browser example (examples/browser-example.html), also the playground on
// GitHub Pages (DD-122): an editor beside the drawing, entirely in the
// browser. It reads nothing but what its reader types, pastes, or picks, and sends
// nothing anywhere; the page's Content-Security-Policy enforces that.

import { parse, layout, renderLayout, scrollableHtml } from "../dist/index.js";
import { attachInteractions } from "../dist/interactive.js";
import { SAMPLES } from "./browser-samples.js";
import { GUIDE } from "./browser-guide.js";
import { diagramFromPaste, promptForAi } from "./browser-ai.js";

const $ = (id) => document.getElementById(id);
/** The whole SVG of the last good drawing, for the downloads */
let currentSvg = "";
/** The lanes of the last good drawing: alias to name */
let laneNames = new Map();
/** What suiren says about the editor's text: the message of the error box, or "" */
let problem = "";
/** The timer that draws a moment after the typing stops */
let typing;

function renderDiagram() {
  clearTimeout(typing);
  try {
    const options = {
      theme: $("theme").value,
      laneOrder: $("laneOrder").checked ? "auto" : "source",
      uniform: $("uniform").checked,
      packedGroups: $("side").checked ? "side" : "stack",
      // Unchecked: whatever the source's "swimlane" line says
      ...($("horizontal").checked ? { orientation: "horizontal" } : {}),
      // Fit the preview's width: wrap text narrower before scrolling
      ...($("fit").checked ? { maxWidth: Math.max(1, $("diagram").clientWidth - 24) } : {}),
      title: "Swimlane diagram",
      interactive: true,
    };
    // Lay out once: the whole SVG for downloads, and a scroll box with
    // sticky lane names for the preview (DD-037)
    const parsed = parse($("source").value);
    const result = layout(parsed, options);
    currentSvg = renderLayout(result, options);
    laneNames = new Map(parsed.lanes.map((lane) => [lane.alias, lane.displayName]));
    $("diagram").innerHTML = scrollableHtml(result, { ...options, maxHeight: "75vh" });
    problem = "";
    $("error").hidden = true;
    $("source").removeAttribute("aria-invalid");
  } catch (e) {
    // The last good drawing stays below the message
    const where = e.line ? ` (line ${e.line}${e.column ? `, column ${e.column}` : ""})` : "";
    const kept = currentSvg ? "\nThe drawing below is the last one without errors." : "";
    problem = e.message + where;
    $("error").textContent = problem + kept;
    $("error").hidden = false;
    $("source").setAttribute("aria-invalid", "true");
  }
}

/** Draws again a moment after the reader stops typing */
function renderSoon() {
  clearTimeout(typing);
  typing = setTimeout(renderDiagram, 300);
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

// PNG: draw the SVG on a canvas at twice its size (zero dependencies)
async function downloadPng() {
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
  canvas.toBlob((blob) => download(blob, "swimlane.png"), "image/png");
}

// PDF: open the SVG alone and use the browser's print dialog ("Save as PDF");
// the new window inherits this page's policy
function printPdf() {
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
    const lane = laneNames.get(node.lane) ?? node.lane;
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
for (const id of ["theme", "laneOrder", "uniform", "side", "horizontal", "fit"]) {
  $(id).addEventListener("change", renderDiagram);
}
$("downloadSvg").addEventListener("click", () => {
  if (currentSvg) download(new Blob([currentSvg], { type: "image/svg+xml" }), "swimlane.svg");
});
$("downloadPng").addEventListener("click", downloadPng);
$("printPdf").addEventListener("click", printPdf);

showSample(SAMPLES[0].id);
