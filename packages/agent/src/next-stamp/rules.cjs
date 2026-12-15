/**
 * The stamp added to a loaded Next config, in memory: the project's own
 * script files gain one loader ahead of every other (./loader.cjs), under
 * Turbopack and under webpack, which stamps each element with its own
 * place. Next 16 and later reach it through their adapter hook
 * (./adapter.cjs), Next 15 through a Node preload that wraps Next's own
 * config load (./preload.cjs, Feega's launcher's way); both in the dev
 * server's phase alone, so a build has no stamp.
 *
 * Turbopack's rules took two shapes: Next 16 takes a list of rule items
 * under a glob, each with a `condition` (`{ not: "foreign" }` keeps
 * `node_modules` out); Next 15 takes one item under a glob, with no
 * condition, under `turbopack` from 15.3 and `experimental.turbo` before
 * (next/dist/server/config-schema.js of 15.5 and 16.5, read 2026-12-15).
 * On 15 the loader keeps `node_modules` out itself (it passes any file
 * outside the project's root through).
 */
"use strict";
const { join } = require("node:path");

const LOADER = join(__dirname, "loader.cjs");
/** The files JSX is written in under Next: a `.ts` file has none. */
const GLOBS = ["*.js", "*.jsx", "*.tsx"];
const SCRIPT = /\.(?:jsx?|tsx)$/u;
const FOREIGN = /[\\/]node_modules[\\/]/u;

/** The major and minor of the Next the project in `dir` runs. */
function nextVersion(dir) {
  const manifest = require(
    require.resolve("next/package.json", { paths: [dir] })
  );
  const [major, minor] = String(manifest.version)
    .split(".")
    .map((part) => Number.parseInt(part, 10));
  return { major, minor };
}

/** A Next 16 rule collection as rule items: its shorthand (loaders alone) as one. */
const ruleItems = (collection) => {
  const items = Array.isArray(collection) ? collection : [collection];
  return items.every((item) => typeof item === "string" || "loader" in item)
    ? [{ loaders: items }]
    : items;
};

/** Their Next 16 rules with ours first under each glob of ours: Turbopack runs every rule a file matches, in order. */
function rulesFrom16(theirs, loader) {
  const rule = { condition: { not: "foreign" }, loaders: [loader] };
  const rules = { ...theirs };
  for (const glob of GLOBS) {
    rules[glob] =
      theirs[glob] === undefined ? rule : [rule, ...ruleItems(theirs[glob])];
  }
  return rules;
}

/**
 * Their Next 15 rules with our loader first under each glob of ours: one
 * item a glob, so ours joins theirs. A glob whose rule is conditional (a
 * record of conditions) or turned off is left as they wrote it, unstamped.
 */
function rulesFrom15(theirs, loader) {
  const rules = { ...theirs };
  for (const glob of GLOBS) {
    const their = theirs[glob];
    if (their === undefined) {
      rules[glob] = { loaders: [loader] };
    } else if (Array.isArray(their)) {
      rules[glob] = [loader, ...their];
    } else if (their && Array.isArray(their.loaders)) {
      rules[glob] = { ...their, loaders: [loader, ...their.loaders] };
    }
  }
  return rules;
}

/** `config` (Next's, loaded for the project in `dir`) with the stamp added under Turbopack and webpack. */
function withStamp(config, dir) {
  const loader = { loader: LOADER, options: { root: dir } };
  const { major, minor } = nextVersion(dir);
  const { webpack } = config;
  const stamped = {
    ...config,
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
  if (major >= 16) {
    stamped.turbopack = {
      ...config.turbopack,
      rules: rulesFrom16(config.turbopack?.rules ?? {}, loader),
    };
  } else if (minor >= 3) {
    stamped.turbopack = {
      ...config.turbopack,
      rules: rulesFrom15(config.turbopack?.rules ?? {}, loader),
    };
  } else {
    const turbo = config.experimental?.turbo;
    stamped.experimental = {
      ...config.experimental,
      turbo: { ...turbo, rules: rulesFrom15(turbo?.rules ?? {}, loader) },
    };
  }
  return stamped;
}

module.exports = { withStamp };
