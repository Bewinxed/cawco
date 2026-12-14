/**
 * CawCo's adapter for `next dev`, Next 16 and later: a preview's command
 * is given NEXT_ADAPTER_PATH naming this file (agent next-stamp.ts), and
 * Next calls `modifyConfig` on the project's loaded config in every phase
 * (next/dist/server/config.js `applyModifyConfig`). In the dev server's
 * phase alone, the project's own script files gain one loader ahead of
 * every other, under Turbopack and under webpack, which stamps each element
 * with its own place (./loader.cjs). Nothing of the project's is written,
 * and a build has no stamp. A project that names its own `adapterPath`
 * keeps it, and gets no stamp.
 */
"use strict";
const { join } = require("node:path");

const LOADER = join(__dirname, "loader.cjs");
/** The files JSX is written in under Next: a `.ts` file has none. */
const GLOBS = ["*.js", "*.jsx", "*.tsx"];
const SCRIPT = /\.(?:jsx?|tsx)$/u;
const FOREIGN = /[\\/]node_modules[\\/]/u;

/** A Turbopack rule collection as rule items: its shorthand (loaders alone) as one. */
const ruleItems = (collection) => {
  const items = Array.isArray(collection) ? collection : [collection];
  return items.every((item) => typeof item === "string" || "loader" in item)
    ? [{ loaders: items }]
    : items;
};

module.exports = {
  name: "CawCo Tune",
  modifyConfig(config, { phase, projectDir }) {
    if (phase !== "phase-development-server") {
      return config;
    }
    const loader = { loader: LOADER, options: { root: projectDir } };
    const rule = { condition: { not: "foreign" }, loaders: [loader] };
    const theirs = config.turbopack?.rules ?? {};
    // Ours first: Turbopack runs every rule a file matches, in order.
    const rules = {};
    for (const glob of GLOBS) {
      rules[glob] =
        theirs[glob] === undefined ? rule : [rule, ...ruleItems(theirs[glob])];
    }
    const { webpack } = config;
    return {
      ...config,
      turbopack: {
        ...config.turbopack,
        rules: { ...rules, ...withoutOurs(theirs) },
      },
      webpack(webpackConfig, context) {
        const out = webpack ? webpack(webpackConfig, context) : webpackConfig;
        out.module.rules.unshift({
          test: SCRIPT,
          exclude: FOREIGN,
          enforce: "pre",
          use: [loader],
        });
        return out;
      },
    };
  },
};

/** Their rules but those under a glob of ours, which ours now hold. */
function withoutOurs(theirs) {
  return Object.fromEntries(
    Object.entries(theirs).filter(([glob]) => !GLOBS.includes(glob))
  );
}
