/**
 * Part of `bun run check`: a house `@utility` sets nothing Tailwind's own
 * utility of the same name sets.
 *
 * A house utility named as a Tailwind utility over a house token
 * (`pe-measure`, with `--spacing-measure` in the theme) is both: Tailwind
 * writes the two bodies into one rule, and where they set the same property
 * the later declaration wins and the other draws nothing (`pe-measure`
 * padded 72ch, where its own body said the column's room past the
 * measure). One that only adds to Tailwind's (`font-mono`, its ligatures off
 * beside Tailwind's face) is an extension and stands.
 *
 * It reads each static `@utility` in the dashboard's stylesheets, asks the
 * dashboard's design system for every utility that name compiles under, and
 * names each property both write. Name the house utility off Tailwind's.
 * Prints `file:line: name` per clash; exits 1 on any.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { __unstable__loadDesignSystem } from "@tailwindcss/node";
import { repoFiles } from "../../../scripts/lib/repo-files";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = [
  "apps/dashboard/src/",
  "apps/dashboard/typography.config.ts",
  "node_modules/",
];

const DASHBOARD = join(import.meta.dir, "..");
const SRC = join(DASHBOARD, "src");
const UTILITY = /^@utility ([\w-]+) \{/gmu;

interface AstNode {
  kind: string;
  name?: string;
  nodes?: AstNode[];
  params?: string;
  property?: string;
  selector?: string;
  value?: string;
}
interface Candidate {
  kind: string;
  root: string;
}
interface DesignSystem {
  compileAstNodes: (candidate: Candidate) => { node: AstNode }[];
  parseCandidate: (raw: string) => Iterable<Candidate>;
}

/** What a compiled utility declares: each property under its rule's and at-rules' conditions. */
function declared(nodes: AstNode[], under = ""): string[] {
  return nodes.flatMap((node) => {
    if (node.kind === "declaration") {
      return node.value === undefined ? [] : [`${under}${node.property}`];
    }
    const condition: Record<string, string> = {
      rule: `${node.selector} `,
      "at-rule": `${node.name} ${node.params} `,
    };
    return declared(node.nodes ?? [], `${under}${condition[node.kind] ?? ""}`);
  });
}

const designSystem = (await __unstable__loadDesignSystem(
  readFileSync(join(SRC, "app.css"), "utf8"),
  { base: SRC }
)) as unknown as DesignSystem;

const clashes: string[] = [];
for (const file of repoFiles(["src"], DASHBOARD)) {
  if (!file.endsWith(".css")) {
    continue;
  }
  const text = readFileSync(join(DASHBOARD, file), "utf8");
  for (const match of text.matchAll(UTILITY)) {
    const name = match[1] ?? "";
    const compiled = [...designSystem.parseCandidate(name)].map(
      (candidate) => ({
        candidate,
        writes: declared(
          designSystem.compileAstNodes(candidate).map(({ node }) => node)
        ),
      })
    );
    const own = compiled.find(
      ({ candidate }) => candidate.kind === "static" && candidate.root === name
    );
    for (const { candidate, writes } of compiled) {
      const both = writes.filter(
        (w) => candidate !== own?.candidate && own?.writes.includes(w)
      );
      if (both.length > 0) {
        const line = text.slice(0, match.index).split("\n").length;
        clashes.push(
          `${file}:${line}: ${name}: Tailwind's own \`${candidate.root}-*\` writes ${both.map((w) => w.replace(`.${name} `, "")).join(", ")} into the same rule`
        );
      }
    }
  }
}
for (const clash of clashes) {
  console.error(`utility-names-check: ${clash}`);
}
console.log(
  clashes.length === 0
    ? "utility-names-check: no house utility sets what Tailwind's utility of its name sets"
    : `utility-names-check: ${clashes.length} house utilities clash with Tailwind's own`
);
process.exit(clashes.length === 0 ? 0 : 1);
