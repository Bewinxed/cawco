/**
 * CawCo's preload for `next dev`, Next 15: a preview's command is given
 * `NODE_OPTIONS=--require <this file>` (agent preview-stamp.ts), since Next
 * 15 calls an adapter's `modifyConfig` only at build and start (15.5
 * next/dist/server/config.js `applyModifyConfig`). It wraps the default
 * export of Next's own `next/dist/server/config.js`, the config load every
 * dev server reads its config through, as Feega's launcher does
 * (`inspect/launcher/next-preload.cjs`), and adds the stamp to what it loads
 * in the dev server's phase alone (./rules.cjs). It rests on that module's
 * path and export, which Next does not publish: run on 15.5 (Tune plan v3,
 * Phase 0 check C5, on 16.5). Every other module, and every other Node
 * process the command starts, is left as it loads.
 */
"use strict";
const Module = require("node:module");
const { withStamp } = require("./rules.cjs");

const CONFIG = /[\\/]next[\\/]dist[\\/]server[\\/]config\.js$/u;
const DEV = "phase-development-server";

const load = Module._load;
Module._load = function cawcoStampLoad(request, parent, isMain, ...rest) {
  const out = load.call(this, request, parent, isMain, ...rest);
  let file = "";
  try {
    file = Module._resolveFilename(request, parent, isMain);
  } catch {
    return out;
  }
  if (!CONFIG.test(file) || typeof out?.default !== "function") {
    return out;
  }
  const original = out.default;
  const wrapped = async (phase, dir, ...options) => {
    const config = await original(phase, dir, ...options);
    return phase === DEV ? withStamp(config, dir) : config;
  };
  return new Proxy(out, {
    get: (target, key) => (key === "default" ? wrapped : target[key]),
  });
};
