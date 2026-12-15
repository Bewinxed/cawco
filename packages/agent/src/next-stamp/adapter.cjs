/**
 * CawCo's adapter for `next dev`, Next 16 and later: a preview's command
 * is given NEXT_ADAPTER_PATH naming this file (agent preview-stamp.ts), and
 * Next calls `modifyConfig` on the project's loaded config in every phase
 * (next/dist/server/config.js `applyModifyConfig`). In the dev server's
 * phase alone the stamp is added (./rules.cjs). Nothing of the project's is
 * written, and a build has no stamp. A project that names its own
 * `adapterPath` keeps it, and gets no stamp.
 */
"use strict";
const { withStamp } = require("./rules.cjs");

module.exports = {
  name: "CawCo Tune",
  modifyConfig(config, { phase, projectDir }) {
    return phase === "phase-development-server"
      ? withStamp(config, projectDir)
      : config;
  },
};
