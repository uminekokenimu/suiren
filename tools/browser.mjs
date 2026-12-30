// Shared headless-browser helpers for the PNG export and the visual check,
// the one place that starts a browser: Chromium, and Firefox or WebKit where
// a check asks for one by name (DD-160).
// Uses playwright-core (a devDependency); the library itself stays free of
// runtime dependencies (DD-025).

import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { isAbsolute, join, relative, resolve } from "node:path";

/**
 * The folder a tool writes to: an absolute path stays as it is, a relative one
 * is taken from `base` (the repository root for the visual check).
 */
export function outputDir(base, path) {
  return resolve(base, path);
}

/** A path for messages: relative to `base` when inside it, else absolute */
export function shownPath(base, path) {
  const r = relative(base, path);
  return r.startsWith("..") || isAbsolute(r) ? path : r;
}

/** The browser engines that a check can ask for, by the names that Playwright installs them under */
export const ENGINES = { chromium: "Chromium", firefox: "Firefox", webkit: "WebKit" };

/**
 * Starts a headless browser. Chromium: CHROMIUM_PATH when set, else the browser
 * Playwright installed, else the Chromium linked in PLAYWRIGHT_BROWSERS_PATH.
 * Firefox and WebKit: the one Playwright installed.
 *
 * The browser needs no network and gets none: its proxy is a stand-in on
 * this machine that refuses every request, so nothing a page or Chromium
 * itself asks for leaves the machine (a full Chrome connects to the origin
 * of each https page it opens, and to Google's services); only 127.0.0.1 is
 * reached directly, where a check may serve pages itself. Every page it opens
 * records what it asked for and was not served by the check (see
 * `unservedRequests`).
 *
 * @param {keyof typeof ENGINES} [engine]
 * @returns {Promise<import("playwright-core").Browser>}
 */
export async function launchBrowser(engine = "chromium") {
  let playwright;
  try {
    playwright = await import("playwright-core");
  } catch {
    throw new Error('playwright-core is not installed: run "npm install"');
  }
  const { chromium } = playwright;
  const standIn = await refusingProxy();
  // Servers of the checks on this machine's loopback address are reached
  // directly (the playground check serves its site there, DD-122); Playwright
  // would otherwise send loopback requests to the proxy too
  const proxy = { server: `http://127.0.0.1:${standIn.address().port}`, bypass: "127.0.0.1" };
  let browser;
  try {
    if (engine !== "chromium") browser = await launch(playwright[engine], { proxy }, engine);
    else if (process.env.CHROMIUM_PATH) browser = await launch(chromium, { executablePath: process.env.CHROMIUM_PATH, proxy });
    else {
      try {
        browser = await chromium.launch({ proxy });
      } catch (e) {
        // A machine with browsers of another Playwright version (newer than
        // the pinned playwright-core at times) keeps a
        // link to its Chromium beside them
        const shared = process.env.PLAYWRIGHT_BROWSERS_PATH && join(process.env.PLAYWRIGHT_BROWSERS_PATH, "chromium");
        if (shared && existsSync(shared)) browser = await launch(chromium, { executablePath: shared, proxy });
        else throw startError(e);
      }
    }
  } catch (e) {
    standIn.close();
    throw e;
  }
  browser.on("disconnected", () => standIn.close());
  return guarded(browser, engine);
}

/** The header that marks an answer of the stand-in proxy (an http request is answered, not tunnelled) */
const REFUSAL_HEADER = "x-suiren-refused";

/**
 * A proxy on this machine that answers every request with a refusal and
 * passes nothing on.
 *
 * @returns {Promise<import("node:net").Server>}
 */
async function refusingProxy() {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => socket.end(`HTTP/1.1 403 Forbidden\r\n${REFUSAL_HEADER}: 1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`));
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  server.unref();
  return server;
}

/** What the pages of each browser asked for and were not served */
const unserved = new WeakMap();

/**
 * Has every page of the browser record the requests it sends to the network
 * (http, https, ws, wss) that end without a response: those that no route of
 * the check served and that the proxy refused. A request that the browser
 * blocks on purpose is not one of them: favicons, blocked on every page, as
 * Chromium asks for them past the routes of a page, which cannot serve them.
 *
 * Firefox and WebKit have no such session with the browser: there the events
 * of Playwright tell, which leave favicons out by themselves.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {keyof typeof ENGINES} engine
 * @returns {import("playwright-core").Browser} The same browser
 */
function guarded(browser, engine) {
  const asked = [];
  unserved.set(browser, asked);
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (options) => {
    const page = await newPage(options);
    if (engine !== "chromium") {
      const network = (request) => /^(https?|wss?):/.test(request.url());
      page.context().on("response", (r) => network(r.request()) && REFUSAL_HEADER in r.headers() && asked.push(`${r.url()} (refused)`));
      page.context().on("requestfailed", (r) => network(r) && asked.push(`${r.url()} (${r.failure()?.errorText || "no response"})`));
      return page;
    }
    const session = await page.context().newCDPSession(page);
    const sent = new Map();
    session.on("Network.requestWillBeSent", (e) => /^(https?|wss?):/.test(e.request.url) && sent.set(e.requestId, e.request.url));
    // An https request fails in the tunnel; an http one gets the refusal as a response
    session.on("Network.responseReceived", (e) => {
      const url = sent.get(e.requestId);
      sent.delete(e.requestId);
      if (url !== undefined && Object.keys(e.response.headers ?? {}).some((h) => h.toLowerCase() === REFUSAL_HEADER)) asked.push(`${url} (refused)`);
    });
    session.on("Network.loadingFailed", (e) => {
      const url = sent.get(e.requestId);
      sent.delete(e.requestId);
      if (url !== undefined && e.blockedReason !== "inspector") asked.push(`${url} (${e.errorText || "no response"})`);
    });
    await session.send("Network.enable");
    await session.send("Network.setBlockedURLs", { urls: ["*/favicon.ico"] });
    return page;
  };
  return browser;
}

/**
 * What the pages of a browser from `launchBrowser` asked for that the check
 * did not serve, in the order asked: each a URL and how it failed. A check
 * needs no network, so any entry is a fault of the check.
 *
 * @param {import("playwright-core").Browser} browser
 * @returns {string[]}
 */
export function unservedRequests(browser) {
  return [...(unserved.get(browser) ?? [])];
}

/** Starts a browser with the given options, with a helpful error. */
async function launch(type, options, engine = "chromium") {
  try {
    return await type.launch(options);
  } catch (e) {
    throw startError(e, engine);
  }
}

/** The error for a browser that does not start. */
function startError(e, engine = "chromium") {
  return new Error(
    `Could not start ${ENGINES[engine]} (${e.message.split("\n")[0]}).\n` +
      `Install it with "npx playwright-core install ${engine}"${engine === "chromium" ? " or set CHROMIUM_PATH" : ""}.`
  );
}

/**
 * Opens a page that shows one SVG on a plain background.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} svg - SVG markup
 * @param {{ scale?: number, colorScheme?: "light" | "dark" }} [options]
 * @returns {Promise<import("playwright-core").Page>}
 */
export async function openSvg(browser, svg, { scale = 1, colorScheme = "light" } = {}) {
  const page = await browser.newPage({ deviceScaleFactor: scale, colorScheme });
  const background = colorScheme === "dark" ? "#0d1117" : "#ffffff";
  await page.setContent(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      html, body { margin: 0; padding: 0; background: ${background}; }
      svg { display: block; }
    </style></head><body>${svg}</body></html>`
  );
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/**
 * Renders an SVG to PNG in the browser.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} svg - SVG markup
 * @param {{ scale?: number, colorScheme?: "light" | "dark" }} [options]
 * @returns {Promise<Buffer>} PNG data
 */
export async function svgToPng(browser, svg, options = {}) {
  const page = await openSvg(browser, svg, options);
  try {
    return await page.locator("svg").first().screenshot({ type: "png" });
  } finally {
    await page.close();
  }
}

/**
 * Renders an SVG to a one-page PDF the size of the drawing. Chromium keeps
 * the SVG as vectors and the text as text, so the PDF zooms without blur
 * and its text can be searched and copied.
 *
 * @param {import("playwright-core").Browser} browser
 * @param {string} svg - SVG markup
 * @param {{ colorScheme?: "light" | "dark" }} [options]
 * @returns {Promise<Buffer>} PDF data
 */
export async function svgToPdf(browser, svg, options = {}) {
  const page = await openSvg(browser, svg, { ...options, scale: 1 });
  try {
    const box = await page.locator("svg").first().boundingBox();
    const width = Math.ceil(box?.width ?? 1);
    const height = Math.ceil(box?.height ?? 1);
    // The screen look (with the chosen color scheme), not the print style
    await page.emulateMedia({ media: "screen", colorScheme: options.colorScheme ?? "light" });
    await page.addStyleTag({ content: `@page { size: ${width}px ${height}px; margin: 0; }` });
    return await page.pdf({ width: `${width}px`, height: `${height}px`, printBackground: true, pageRanges: "1" });
  } finally {
    await page.close();
  }
}
