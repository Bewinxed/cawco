// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/mixes-to-roles.ts [--dry]`: a colour at a share is
 * a role, declared once in the token sheets (the decisions ledger, C2;
 * house/no-color-share over `color-mix()` and no-raw-css-values.grit). Each
 * `color-mix()` outside `src/lib/tokens/`:
 *
 *   the ground at 0% (a fade's clear end)  `var(--ground-clear)`, the
 *                                          ladder's at every level
 *                                          (scripts/tokens.ts)
 *   a colour worked out at a share in      `transparent`, the fade's end
 *   script (accounts/figure.ts `rc`)       its own track rests at
 *   a stylesheet's utility that mixes      moved whole into theme.css
 *   (design.css)
 *   a stylesheet's rule that mixes         its mixing declarations moved
 *   (app.css)                              into a theme.css utility named
 *                                          for what it paints, the rule
 *                                          applying it
 *
 * A mix none of these fits is listed and left. Safe to run twice.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DASHBOARD, dashboardFiles, dry, read, Tally } from "./lib/lint-sites";

const CLEAR =
  /color-mix\(in (?:oklch|oklab|srgb),\s*var\(--ground\)\s+0%,\s*transparent\)/gu;
const FIGURE = "src/lib/cawco/accounts/figure.ts";
const RC_BEFORE = `  const rc = (v: string, alpha?: number): string => {
    probe.style.color =
      alpha === undefined
        ? v
        : \`color-mix(in oklab, \${v} \${alpha * 100}%, transparent)\`;
    return getComputedStyle(probe).color;
  };`;
const RC_AFTER = `  const rc = (v: string): string => {
    probe.style.color = v;
    return getComputedStyle(probe).color;
  };`;
const RC_CALL = "rc(L[i].c, 0)";
const RC_CALL_AFTER = 'rc("transparent")';

const THEME = "src/lib/tokens/theme.css";
/** design.css's utilities that mix, moved whole. */
const MOVED_UTILITIES = [
  "bg-suggest-tint",
  "bg-suggest-tint-hover",
  "arc-week",
];
/** app.css's mixing declarations, each set a theme.css utility of its own. */
const RULE_ROLES: { name: string; props: string[]; why: string }[] = [
  {
    name: "edge-under-scrim",
    props: ["--edge-top-background", "--edge-bottom-background"],
    why: "The screen edges while a scrim is open: the page's ground at the scrim's\n   strength over what stands under each edge.",
  },
  {
    name: "tab-rim-ink",
    props: ["--hang-rim"],
    why: "A tab's rim's ink at the strength it wears it now, between its rest and\n   its full strength by how picked it is (`--pick`), over the interface grey.",
  },
];

const tally = new Tally();
const written = new Map<string, string>();
const textOf = (file: string) => written.get(file) ?? read(file);

// Strings in the dashboard's components.
for (const file of dashboardFiles()) {
  if (file.startsWith("src/lib/tokens/")) {
    continue;
  }
  let text = textOf(file);
  const before = text;
  text = text.replace(CLEAR, () => {
    tally.count("the ground at 0%", "var(--ground-clear)");
    return "var(--ground-clear)";
  });
  if (file === FIGURE && text.includes(RC_BEFORE)) {
    text = text.replace(RC_BEFORE, RC_AFTER).replace(RC_CALL, RC_CALL_AFTER);
    tally.count("a lane's ink at 0% (figure.ts rc)", "transparent");
  }
  if (text !== before) {
    written.set(file, text);
  }
}

/** A block from its leading comment (if any) to its closing brace, braces balanced. */
function blockAt(text: string, start: number): [number, number] {
  let from = start;
  const lead = text.slice(0, start).match(/\/\*(?:(?!\*\/)[\s\S])*\*\/\s*$/u);
  if (lead) {
    from = start - lead[0].length;
  }
  let depth = 0;
  for (let i = text.indexOf("{", start); i < text.length; i += 1) {
    if (text[i] === "{") {
      depth += 1;
    } else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return [from, i + 1];
      }
    }
  }
  throw new Error(`unbalanced block at ${start}`);
}

/** A declaration `prop: …;` from its start, parentheses balanced. */
function declarationAt(text: string, start: number): [number, number] {
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "(") {
      depth += 1;
    } else if (text[i] === ")") {
      depth -= 1;
    } else if (text[i] === ";" && depth === 0) {
      return [start, i + 1];
    }
  }
  throw new Error(`unended declaration at ${start}`);
}

let theme = textOf(THEME);
const added: string[] = [];

let design = textOf("src/design.css");
for (const name of MOVED_UTILITIES) {
  const at = design.indexOf(`@utility ${name} {`);
  if (at < 0) {
    tally.leave(`src/design.css @utility ${name}`, "not there: moved already");
    continue;
  }
  const [from, to] = blockAt(design, at);
  added.push(design.slice(from, to).trim());
  design = `${design.slice(0, from).trimEnd()}\n${design.slice(to).replace(/^\n+/u, "\n")}`;
  tally.count(`design.css @utility ${name}`, "theme.css");
}
written.set("src/design.css", design);

let app = textOf("src/app.css");
for (const role of RULE_ROLES) {
  const declarations: string[] = [];
  for (const prop of role.props) {
    const at = app.indexOf(`${prop}: color-mix(`);
    if (at < 0) {
      continue;
    }
    const lineStart = app.lastIndexOf("\n", at) + 1;
    const [, to] = declarationAt(app, at);
    declarations.push(app.slice(at, to));
    const first = declarations.length === 1;
    const indent = app.slice(lineStart, at);
    app =
      app.slice(0, lineStart) +
      (first ? `${indent}@apply ${role.name};\n` : "") +
      app.slice(to).replace(/^\n/u, "");
  }
  if (declarations.length === 0) {
    tally.leave(
      `src/app.css ${role.props.join(", ")}`,
      "not there: moved already"
    );
    continue;
  }
  added.push(
    `/* ${role.why} */\n@utility ${role.name} {\n  ${declarations.join("\n  ")}\n}`
  );
  tally.count(
    `app.css ${role.props.join(", ")}`,
    `theme.css @utility ${role.name}`
  );
}
written.set("src/app.css", app);

if (added.length > 0) {
  theme = `${theme.trimEnd()}\n\n/* Colours at a share that a sheet laid by hand, declared here as roles
   (the decisions ledger, C2; scripts/codemods/mixes-to-roles.ts). */
${added.join("\n\n")}\n`;
  written.set(THEME, theme);
}

// What is left: every `color-mix(` outside the token sheets.
for (const file of [...dashboardFiles(), "src/design.css", "src/app.css"]) {
  if (file.startsWith("src/lib/tokens/")) {
    continue;
  }
  const text = textOf(file);
  for (const m of text.matchAll(/color-mix\(/gu)) {
    tally.leave(
      `${file}:${text.slice(0, m.index).split("\n").length}`,
      "a mix no role here fits"
    );
  }
}

tally.print("mixes-to-roles");
for (const [file, text] of written) {
  if (text === readFileSync(join(DASHBOARD, file), "utf8")) {
    continue;
  }
  if (dry) {
    const scratch = join(process.env.TMPDIR ?? "/tmp", "mixes-after");
    writeFileSync(scratch, text);
    const diff = Bun.spawnSync({
      cmd: [
        "diff",
        "-u",
        "--label",
        `a/${file}`,
        "--label",
        `b/${file}`,
        join(DASHBOARD, file),
        scratch,
      ],
      env: process.env,
    });
    console.log(`\n${diff.stdout.toString()}`);
  } else {
    writeFileSync(join(DASHBOARD, file), text);
    console.log(`wrote ${file}`);
  }
}
