// biome-ignore-all lint/performance/useTopLevelRegex: a codemod, run by hand, never on a hot path.
/**
 * `bun scripts/codemods/one-primary.ts [--dry]`: a Button draws its
 * surface's one primary through its surface's claim, never a variant (the
 * decisions ledger, C5 "Coral is the act: one primary per surface"; DESIGN.md,
 * Colour, focus and type):
 *
 *   <Button variant="primary">Save</Button>    <Button seat={primary}>Save</Button>
 *
 * with `const primary = claimPrimary();` once in the file's script and
 * `claimPrimary` imported beside Button. Where a surface drew two primaries
 * at once, each is read (`READINGS`, each with why; design/ledger/person-reads.md):
 * the one not its act takes the neutral, and a list whose rows each carry
 * the same act claims with `listPrimary`, a claim that yields, so its first
 * row's draws the primary and nothing else's on the surface is outdrawn.
 * The readings apply to a Button still written `variant="primary"` and to
 * one already seated (`seat={primary}`). The dry run reads every file's
 * primaries against each other: two in one file stand apart when they are
 * branches one of which shows (an `{#if}`'s, an `{#await}`'s), and the
 * rest are listed for reading (drawn together, in a loop, in a snippet).
 * Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  lineAt,
  model as lint,
  modelOf,
  read,
  Tally,
} from "./lib/lint-sites";

const BUTTON_MODULE = "#lib/components/ui/button/index.js";
const CLAIM = "  const primary = claimPrimary();\n";

const LIST_CLAIM = "  const listPrimary = claimPrimary({ yields: true });\n";

/**
 * Primaries a surface drew together, by file and a piece of the Button's
 * own tag that names it, each with its reading: `neutral`, not the act the
 * surface is for; `yields`, one of a list's rows that each carry the act.
 */
const READINGS: Record<
  string,
  { at: string; how: "neutral" | "yields"; why: string }[]
> = {
  "src/lib/cawco/config/ConnectionsSection.svelte": [
    {
      at: "words.ghConnectOne",
      how: "neutral",
      why: "each GitHub sign-in's Connect is a row's act; the section's act is its head's Sign in",
    },
  ],
  "src/lib/cawco/tasks/TaskNeeds.svelte": [
    {
      at: 'label="Answer"',
      how: "yields",
      why: "each blocked ask carries Answer; the first ask's is the task's act, and a failed attempt's Try again outdraws them",
    },
  ],
  "src/lib/cawco/transcript/Delegate.svelte": [
    {
      at: "delegateReachWords.allowAsk",
      how: "yields",
      why: "each waiting reach ask carries Allow, across every delegate in the transcript; the first one standing is the act, and an ask over the composer outdraws them",
    },
  ],
  "src/lib/cawco/PeekPane.svelte": [
    {
      at: "href={target.href}",
      how: "yields",
      why: "each parked request carries its Answer; the first parked one's is the pane's act",
    },
    {
      at: "request.browserAsk",
      how: "yields",
      why: "each parked browser ask carries its press; the first parked one's is the pane's act",
    },
  ],
  "src/lib/cawco/canvas/CanvasStages.svelte": [
    {
      at: "stage.again()",
      how: "yields",
      why: "each unreached stage carries Try again; the first one's is the canvas's act",
    },
  ],
};

interface Node {
  attributes?: {
    type: string;
    name: string;
    start: number;
    end: number;
    value: unknown;
  }[];
  end: number;
  name?: string;
  start: number;
  type: string;
}

/** The static value of an attribute, or null. */
const staticValue = (attribute: { value: unknown }): string | null => {
  const value = Array.isArray(attribute.value) ? attribute.value : [];
  return value.length === 1 && value[0].type === "Text" ? value[0].data : null;
};

/** Each primary Button of a file: its node and its `variant` attribute. */
function primariesOf(file: string) {
  const m = modelOf(file);
  const found: { node: Node; attribute: Node }[] = [];
  lint.eachNode(m, (node: Node) => {
    if (node.type !== "Component" || node.name !== "Button") {
      return;
    }
    const variant = node.attributes?.find(
      (a) => a.type === "Attribute" && a.name === "variant"
    );
    if (variant && staticValue(variant) === "primary") {
      found.push({ node, attribute: variant });
      return;
    }
    // One already seated on the file's claim, for its reading.
    const seat = node.attributes?.find(
      (a) =>
        a.type === "Attribute" &&
        a.name === "seat" &&
        /^seat=\{primary\}$/u.test(read(file).slice(a.start, a.end))
    );
    if (seat) {
      found.push({ node, attribute: seat });
    }
  });
  return { m, found };
}

/** A node's ancestors, nearest first. */
const ancestors = (m: unknown, node: Node): Node[] => {
  const out: Node[] = [];
  for (let at = lint.parentOf(m, node); at; at = lint.parentOf(m, at)) {
    out.push(at);
  }
  return out;
};

/** How two primaries of one file stand to each other. */
function standing(m: unknown, a: Node, b: Node): string {
  const up = ancestors(m, a);
  const theirs = new Set(ancestors(m, b));
  const shared = up.find((n) => theirs.has(n));
  if (!shared) {
    return "together";
  }
  // Fragments sit between a block and its branches: the branch is the
  // fragment each one stands under.
  const branchOf = (x: Node) => {
    const chain = [x, ...ancestors(m, x)];
    const at = chain.indexOf(shared);
    return chain[at - 1];
  };
  const [ba, bb] = [branchOf(a), branchOf(b)];
  if (["IfBlock", "AwaitBlock"].includes(shared.type) && ba !== bb) {
    return "branches";
  }
  return "together";
}

const tally = new Tally();
const edits = new Edits();
const readings: string[] = [];

for (const file of dashboardFiles()) {
  if (!file.endsWith(".svelte")) {
    continue;
  }
  const { m, found } = primariesOf(file);
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const where = (n: Node) => `${file}:${lineAt(text, n.start)}`;
  // Each one's reading against the others in its file, and whether it
  // stands in a loop or a snippet (drawn once per row, or wherever the
  // snippet is rendered).
  for (const { node } of found) {
    const up = ancestors(m, node).map((n) => n.type);
    const notes = [
      up.includes("EachBlock") && "in a loop",
      up.includes("SnippetBlock") && "in a snippet",
    ].filter(Boolean);
    if (notes.length > 0) {
      readings.push(`${where(node)}  ${notes.join(", ")}`);
    }
  }
  for (let i = 0; i < found.length; i += 1) {
    for (let j = i + 1; j < found.length; j += 1) {
      const a = found[i] as { node: Node };
      const b = found[j] as { node: Node };
      readings.push(
        `${where(a.node)} & line ${lineAt(text, b.node.start)}  ${standing(m, a.node, b.node)}`
      );
    }
  }
  let seated = 0;
  let listed = false;
  for (const { node, attribute } of found) {
    const place = where(attribute);
    const tag = text.slice(
      node.start,
      (node.attributes?.at(-1) ?? attribute).end
    );
    const reading = (READINGS[file] ?? []).find((r) => tag.includes(r.at));
    const from = text.slice(attribute.start, attribute.end);
    if (reading?.how === "neutral") {
      tally.count(from, `the neutral (${place}: ${reading.why})`);
      // The attribute and the space before it go: the neutral is the default.
      edits.add(file, {
        start: attribute.start - 1,
        end: attribute.end,
        text: "",
      });
      continue;
    }
    if (reading?.how === "yields") {
      tally.count(from, `seat={listPrimary} (${place}: ${reading.why})`);
      edits.add(file, {
        start: attribute.start,
        end: attribute.end,
        text: "seat={listPrimary}",
      });
      listed = true;
      continue;
    }
    if (from === "seat={primary}") {
      continue;
    }
    tally.count(from, "seat={primary}");
    edits.add(file, {
      start: attribute.start,
      end: attribute.end,
      text: "seat={primary}",
    });
    seated += 1;
  }
  if (listed && !text.includes("const listPrimary =")) {
    const claimed = /^\s*const \w+ = claimPrimary\(\);\n/mu.exec(text);
    if (claimed) {
      const at = claimed.index + claimed[0].length;
      edits.add(file, { start: at, end: at, text: LIST_CLAIM });
    } else {
      tally.leave(
        file,
        "no claim to stand its list's claim beside: claim by hand"
      );
    }
  }
  if (seated === 0) {
    continue;
  }
  if (/\bconst primary = claimPrimary\(\);/u.test(text)) {
    continue;
  }
  // The name `primary` must be free in the file.
  const { instance } = (
    m as { ast: { instance?: Node & { content: { body: Node[] } } } }
  ).ast;
  if (!instance) {
    tally.leave(file, "no instance script to claim the primary in");
    continue;
  }
  const scriptText = text.slice(instance.start, instance.end);
  if (/(?<![\w."'$-])primary(?![\w"'-])/u.test(scriptText)) {
    tally.leave(file, "`primary` is a name of its own here: claim by hand");
    continue;
  }
  const { body } = instance.content;
  const imports = body.filter(
    (s) => s.type === "ImportDeclaration"
  ) as (Node & {
    source: { value: string };
    specifiers: { local: { name: string }; end: number }[];
  })[];
  const fromButton = imports.find((s) => s.source.value === BUTTON_MODULE);
  if (fromButton) {
    const last = fromButton.specifiers.at(-1);
    if (
      last &&
      !fromButton.specifiers.some((s) => s.local.name === "claimPrimary")
    ) {
      edits.add(file, {
        start: last.end,
        end: last.end,
        text: ", claimPrimary",
      });
    }
  } else {
    tally.leave(
      file,
      "Button comes from elsewhere: import claimPrimary by hand"
    );
    continue;
  }
  const lastImport = imports.at(-1) as Node;
  const lineEnd = text.indexOf("\n", lastImport.end) + 1;
  edits.add(file, { start: lineEnd, end: lineEnd, text: CLAIM });
}

tally.print("one-primary");
console.log(
  "\n## Readings (two primaries of one file, and primaries in loops or snippets)\n"
);
for (const line of readings) {
  console.log(line);
}
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
