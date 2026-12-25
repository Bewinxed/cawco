/**
 * `golar lint` as `bun run check` runs it (scripts/check.ts): Golar's rules
 * (golar.config.ts: the switch check and the design rules) over the files
 * the list at `CAWCO_CHECK_FILES` names, or every file when it is unset, and
 * over the fixtures, held to their list (lint/fixtures/expected.txt).
 *
 * The rules must report each planted finding at its place and nothing else
 * there: a rule that quietly reads nothing finds nothing, and fails here
 * instead of passing in silence. A finding outside the fixtures fails the
 * run.
 *
 * Golar runs under Node, which must be on PATH: it does not run under Bun
 * (auvred/golar#31). Its `lint` exits 1 when a rule reported (the Golar
 * fork, Bewinxed/golar 0.1.11-cawco.6), which a run always does, for the
 * fixtures.
 */
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

// What the golar CLI reads that no import reaches: its config, the rules and
// their fixtures, Golar itself as installed (its patches with it), and the
// stylesheets the design rules resolve.
export const checkReads = [
  "golar.config.ts",
  "scripts/lint/",
  "node_modules/",
  "apps/dashboard/src/**/*.css",
];

const ROOT = join(import.meta.dir, "../..");
const GOLAR = join(ROOT, "node_modules/golar/dist/bin.js");
const FIXTURES = "scripts/lint/fixtures/";
/** A report as Golar prints it: `path:line:column: rule: message`. */
const SPACES = /\s+/u;
const FINDING = /^(\S[^:]*):(\d+):(\d+): ([\w/-]+): /u;

const fail = (why: string, said = ""): never => {
  if (said) {
    console.error(said);
  }
  console.error(`golar lint: ${why}`);
  process.exit(1);
};

const node = Bun.which("node");
if (!node) {
  fail("needs Node on PATH: Golar does not run under Bun");
}
// `bun run` puts a `node` of its own on PATH when the machine has none.
if (realpathSync(node as string) === realpathSync(process.execPath)) {
  fail(`\`node\` on PATH is Bun (${node}); Golar needs Node itself`);
}

interface Expected {
  column: number;
  file: string;
  line: number;
  rule: string;
}
const expected: Expected[] = (
  await Bun.file(join(ROOT, FIXTURES, "expected.txt")).text()
)
  .split("\n")
  .filter((line) => line.trim() && !line.startsWith("#"))
  .map((line) => {
    const [place = "", rule = ""] = line.trim().split(SPACES);
    const [file = "", at = "0", column = "0"] = place.split(":");
    return {
      file,
      line: Number(at),
      column: Number(column),
      rule,
    };
  });

/**
 * The parts Golar lints one after the other, each in a process of its own
 * (golar.config.ts `CAWCO_GOLAR_PART`): the dashboard's files, then every
 * other. One run over every file held the programs and type caches of all
 * 27 projects at once to its end: 8.2 to 9.1 GiB resident, past the leak
 * threshold the machine watches. Apart, 6.0 GiB and 5.5, in the same time
 * (34 s and 19 s against 50). Each part lints the fixtures too, so a
 * finding is counted once. Go collects at a quarter over what each holds
 * instead of at double, which took the one run's peak from 8.1 GiB to 7.5.
 */
const PARTS = ["dashboard", "rest"] as const;
const LIST = process.env.CAWCO_CHECK_FILES;
const listed = LIST
  ? readFileSync(LIST, "utf8").split("\n").filter(Boolean)
  : undefined;
/**
 * The parts that hold a file to lint: one that holds none would load its
 * programs for the fixtures alone (22 CPU-seconds for the rest, 35 for the
 * dashboard, 2026-12-25), which the other proves. A list with no file in
 * either still proves the rules, in the cheaper one.
 */
const holding = PARTS.filter(
  (part) =>
    !listed ||
    listed.some(
      (file) => file.startsWith("apps/dashboard/") === (part === "dashboard")
    )
);
const parts = holding.length > 0 ? holding : (["rest"] as const);

const runs = parts.map((part) =>
  Bun.spawnSync([node as string, GOLAR, "lint"], {
    cwd: ROOT,
    env: { ...process.env, CAWCO_GOLAR_PART: part, GOGC: "25" },
    stdout: "pipe",
    stderr: "pipe",
  })
);
const output = [
  ...new Set(
    runs.flatMap((run) => `${run.stdout}${run.stderr}`.trim().split("\n"))
  ),
].join("\n");
const findings = output.split("\n").flatMap((line) => {
  const m = FINDING.exec(line);
  return m
    ? [
        {
          file: m[1] as string,
          line: Number(m[2]),
          column: Number(m[3]),
          rule: m[4] as string,
          text: line,
        },
      ]
    : [];
});

for (const [at, run] of runs.entries()) {
  if (run.exitCode !== 1) {
    fail(
      run.exitCode === 0
        ? `Golar exited 0 on the ${parts[at]} part, which it does only with no finding at all, so its rules found nothing they must find`
        : `Golar ended the ${parts[at]} part with exit ${run.exitCode ?? `signal ${run.signalCode}`}`,
      output
    );
  }
}

const proof = findings.filter((f) => f.file.startsWith(FIXTURES));
const found = findings.filter((f) => !f.file.startsWith(FIXTURES));
const matches = (e: Expected, f: (typeof findings)[number]): boolean =>
  e.file === f.file &&
  e.rule === f.rule &&
  e.line === f.line &&
  e.column === f.column;
const missing = expected.filter((e) => !proof.some((f) => matches(e, f)));
const extra = proof.filter((f) => !expected.some((e) => matches(e, f)));
if (missing.length > 0 || extra.length > 0) {
  fail(
    `the fixtures' findings are not their list (${FIXTURES}expected.txt):\n${[
      ...missing.map(
        (e) => `  missing ${e.file}:${e.line}:${e.column} ${e.rule}`
      ),
      ...extra.map((f) => `  extra   ${f.text}`),
    ].join("\n")}`,
    output
  );
}
if (found.length > 0) {
  fail(`${found.length} finding(s)`, found.map((f) => f.text).join("\n"));
}
console.log(
  `golar lint: every rule found its planted mistakes (${proof.length}) and nothing else`
);
