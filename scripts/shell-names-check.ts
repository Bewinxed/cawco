/**
 * Part of `bun run check`: no shell text names a variable with a character
 * past ASCII straight after it. macOS's /bin/sh is bash 3.2, which in a UTF-8
 * locale reads that character's first byte into the name, so under `set -u`
 * the script ends there: `"Downloading CawCo $VERSION…"` stopped the public
 * installer on every Mac opened from Terminal, from 0.1.14 to 0.1.16
 * (2026-12-24). Braces end the name: `${VERSION}…`.
 *
 * Read over every tracked file that is shell or may hold shell text a
 * script writes (the installer is TypeScript).
 *
 *   bun scripts/shell-names-check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, repoFiles } from "./lib/repo-files";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["./"];

const HOLDS_SHELL =
  /\.(?:sh|bash|ya?ml|[cm]?[jt]s|svelte)$|^scripts\/git-hooks\//u;
const RUNS_ON = /\$[A-Za-z_]\w*[^\p{ASCII}]/u;

// The check proves itself on both spellings before it reads anything.
const braced = ["$", "{VERSION}…"].join("");
if (!RUNS_ON.test("$VERSION…") || RUNS_ON.test(`${braced} $VERSION...`)) {
  throw new Error(`shell-names-check no longer tells $NAME… from ${braced}`);
}

const hits = repoFiles()
  .filter(
    (file) => HOLDS_SHELL.test(file) && file !== "scripts/shell-names-check.ts"
  )
  .flatMap((file) =>
    readFileSync(join(ROOT, file), "utf8")
      .split("\n")
      .flatMap((line, index) =>
        RUNS_ON.test(line) ? [`${file}:${index + 1}: ${line.trim()}`] : []
      )
  );

if (hits.length > 0) {
  console.error(
    `shell-names-check: macOS's sh reads the character after these names into them. Write \${NAME}:\n${hits.join("\n")}`
  );
  process.exit(1);
}
console.log("shell-names-check: every variable's name ends where it should");
