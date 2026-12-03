/**
 * `bun scripts/dashboard-languages-check.ts` (part of `bun run check`): the
 * dashboard's source is TypeScript or Rust. The owner's rule: "Prefer
 * TypeScript or Rust for code in the dashboard, and embed another language
 * like Python only when necessary."
 *
 * Every file git tracks or would track under apps/dashboard is read. One is
 * in another language when:
 *
 * - its extension is another language's ({@link OTHER}), JavaScript's among
 *   them;
 * - it has no extension and starts with a `#!` line: a script for that
 *   interpreter;
 * - it is a `.svelte` file with a `<script>` that is not `lang="ts"`;
 * - it is an `.html` file with an inline `<script>` that is code (no `src`,
 *   and no data type such as `application/json`).
 *
 * Such a file stands only when apps/dashboard/other-languages.txt names it
 * with why it must be (`path: reason`, one a line). A line with no reason, or
 * naming a file that is gone or is TypeScript after all, fails too, so the
 * list holds only what is still needed. Before it reads the tree the check
 * judges planted files, each in a language or not, and stops unless it reads
 * every one right. Prints each file; exits 1 on any.
 */
import { extname, join } from "node:path";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/dashboard/"];

const ROOT = join(import.meta.dir, "..");
const DASHBOARD = "apps/dashboard";
const ALLOWED = `${DASHBOARD}/other-languages.txt`;

/** Extensions of languages that are neither TypeScript nor Rust. */
const OTHER: Record<string, string> = {
  ".js": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".jsx": "JavaScript",
  ".py": "Python",
  ".pyw": "Python",
  ".ipynb": "Python",
  ".sh": "shell",
  ".bash": "shell",
  ".zsh": "shell",
  ".fish": "shell",
  ".ps1": "PowerShell",
  ".bat": "batch",
  ".cmd": "batch",
  ".rb": "Ruby",
  ".go": "Go",
  ".pl": "Perl",
  ".pm": "Perl",
  ".php": "PHP",
  ".lua": "Lua",
  ".java": "Java",
  ".kt": "Kotlin",
  ".kts": "Kotlin",
  ".scala": "Scala",
  ".groovy": "Groovy",
  ".swift": "Swift",
  ".m": "Objective-C",
  ".mm": "Objective-C",
  ".c": "C",
  ".h": "C",
  ".cc": "C++",
  ".cpp": "C++",
  ".cxx": "C++",
  ".hpp": "C++",
  ".cs": "C#",
  ".fs": "F#",
  ".vb": "Visual Basic",
  ".dart": "Dart",
  ".zig": "Zig",
  ".nim": "Nim",
  ".r": "R",
  ".jl": "Julia",
  ".ex": "Elixir",
  ".exs": "Elixir",
  ".erl": "Erlang",
  ".hs": "Haskell",
  ".ml": "OCaml",
  ".clj": "Clojure",
  ".cljs": "Clojure",
  ".elm": "Elm",
  ".coffee": "CoffeeScript",
  ".vue": "Vue",
  ".astro": "Astro",
  ".wat": "WebAssembly text",
};

const SCRIPT_TAG = /<script\b([^>]*)>/giu;
const TS_LANG = /\blang\s*=\s*["']?ts["']?/iu;
const SRC = /\bsrc\s*=/iu;
/** A `<script>` type that holds data, not code. */
const DATA_TYPE =
  /\btype\s*=\s*["']?(?:application\/(?:ld\+)?json|importmap|speculationrules)["']?/iu;
const SHEBANG = /^#!\s*(\S+)(?:\s+(\S+))?/u;

/** The language `path` is written in when it is neither TypeScript nor Rust, else undefined. */
const otherLanguage = (path: string, text: string): string | undefined => {
  const extension = extname(path).toLowerCase();
  const named = OTHER[extension];
  if (named) {
    return named;
  }
  if (extension === "") {
    const bang = SHEBANG.exec(text);
    if (bang) {
      const [, interpreter = "", argument] = bang;
      const program = interpreter.endsWith("/env")
        ? (argument ?? "")
        : interpreter;
      return `a ${program.split("/").at(-1)} script`;
    }
    return undefined;
  }
  const scripts = [...text.matchAll(SCRIPT_TAG)].map((m) => m[1] ?? "");
  if (extension === ".svelte") {
    return scripts.some((attributes) => !TS_LANG.test(attributes))
      ? 'JavaScript (a <script> that is not lang="ts")'
      : undefined;
  }
  if (extension === ".html") {
    return scripts.some(
      (attributes) => !(SRC.test(attributes) || DATA_TYPE.test(attributes))
    )
      ? "JavaScript (an inline <script>)"
      : undefined;
  }
  return undefined;
};

/** The allowlist's entries by path, and the lines that break its form. */
const readAllowed = (
  text: string
): { broken: string[]; reasons: Map<string, string> } => {
  const reasons = new Map<string, string>();
  const broken: string[] = [];
  for (const [index, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const colon = line.indexOf(": ");
    const path = colon === -1 ? line : line.slice(0, colon);
    const reason = colon === -1 ? "" : line.slice(colon + 2).trim();
    if (!reason) {
      broken.push(
        `${ALLOWED}:${index + 1}: ${path} names no reason (write \`path: why it must be\`)`
      );
    }
    reasons.set(path, reason);
  }
  return { broken, reasons };
};

/** What fails over these files and this allowlist. */
const judge = (
  tree: ReadonlyMap<string, string>,
  allowedText: string
): string[] => {
  const { broken, reasons } = readAllowed(allowedText);
  const out = [...broken];
  for (const [path, text] of tree) {
    const language = otherLanguage(path, text);
    if (language && !reasons.has(path)) {
      out.push(`${path}: ${language}`);
    }
  }
  for (const path of reasons.keys()) {
    const text = tree.get(path);
    if (text === undefined) {
      out.push(`${ALLOWED}: ${path} is gone; take its line out`);
    } else if (!otherLanguage(path, text)) {
      out.push(
        `${ALLOWED}: ${path} is TypeScript or Rust now; take its line out`
      );
    }
  }
  return out;
};

/* The planted files: what each must read as. */
const PLANTED: [path: string, text: string, other: boolean][] = [
  ["p/tool.py", "print('hi')\n", true],
  ["p/serve.js", "export {};\n", true],
  ["p/run", "#!python3\nprint()\n", true],
  ["p/Bare.svelte", "<script>\n  let n = 0;\n</script>\n", true],
  ["p/page.html", "<script>document.title = 'x';</script>\n", true],
  ["p/main.ts", "export const n = 1;\n", false],
  ["p/lib.rs", "fn main() {}\n", false],
  ["p/Typed.svelte", '<script lang="ts" module>\n</script>\n', false],
  ["p/entry.html", '<script src="./main.ts" type="module"></script>\n', false],
  ["p/data.html", '<script type="application/json">{}</script>\n', false],
  ["p/README", "Plain words.\n", false],
];
const misread = PLANTED.filter(
  ([path, text, other]) => Boolean(otherLanguage(path, text)) !== other
);
const plantedFiles = new Map(PLANTED.map(([path, text]) => [path, text]));
const plantedVerdict = judge(
  plantedFiles,
  "p/serve.js: runs under node\np/tool.py\np/main.ts: is TypeScript\n"
);
// Refused: run, Bare.svelte, page.html; tool.py's line has no reason; main.ts is no other language.
const PLANTED_FAILS = 5;
if (misread.length > 0 || plantedVerdict.length !== PLANTED_FAILS) {
  console.error(
    `dashboard languages: the planted files read wrong:\n${[
      ...misread.map(
        ([path, , other]) =>
          `  ${path}: read as ${other ? "TypeScript or Rust" : "another language"}`
      ),
      `  ${plantedVerdict.length} failures over the planted tree, want ${PLANTED_FAILS}:`,
      ...plantedVerdict.map((line) => `    ${line}`),
    ].join("\n")}`
  );
  process.exit(2);
}

/* The tree. */
const listed = await Bun.$`git ls-files -co --exclude-standard -- ${DASHBOARD}`
  .cwd(ROOT)
  .quiet()
  .nothrow();
if (listed.exitCode !== 0) {
  console.error(`git ls-files failed: ${listed.stderr.toString().trim()}`);
  process.exit(2);
}
const files = new Map<string, string>();
for (const path of listed.stdout.toString().split("\n").filter(Boolean)) {
  const file = Bun.file(join(ROOT, path));
  if (await file.exists()) {
    // Only the head of a file it may refuse by its first line, and the text of a page.
    const extension = extname(path).toLowerCase();
    const reads =
      extension === "" || extension === ".svelte" || extension === ".html";
    files.set(path, reads ? await file.text() : "");
  }
}
const allowedFile = Bun.file(join(ROOT, ALLOWED));
const found = judge(
  files,
  (await allowedFile.exists()) ? await allowedFile.text() : ""
);
if (found.length > 0) {
  console.error(
    `The dashboard's code is TypeScript or Rust; another language only where it must be, named with why in ${ALLOWED} (scripts/dashboard-languages-check.ts):\n${found.map((line) => `  ${line}`).join("\n")}`
  );
  process.exit(1);
}
console.log(
  `dashboard languages: ${files.size} files, each TypeScript, Rust or no code, but the ${readAllowed(await allowedFile.text()).reasons.size} named in ${ALLOWED}`
);
