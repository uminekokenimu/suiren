// The thread that draws for the extension (DD-070): previews of .swim files
// and the files to save. extension.cjs starts it through the render queue of
// swim.mjs, which sends one job at a time ({ id, job }) and stops this
// thread when the text of the job it draws has changed, when nobody waits
// for it any more, or when it takes too long (DD-164). The library is
// loaded as extension.cjs loads it, with import().
"use strict";

const { parentPort } = require("node:worker_threads");

const loaded = import("./swim.mjs");

parentPort.on("message", async ({ id, job }) => {
  const swim = await loaded;
  parentPort.postMessage({ id, result: swim.draw(job) });
});
