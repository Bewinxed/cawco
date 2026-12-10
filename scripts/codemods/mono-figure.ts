// biome-ignore-all lint/performance/useTopLevelRegex: a one-shot script, run by hand, never on a hot path.
/**
 * `bun scripts/codemods/mono-figure.ts [--dry]`: the mono face comes with the
 * code role (the decisions ledger, T4; scripts/lint/mono-in-code-role.grit),
 * so the `mono-figure` utility, the mono set alone at its line's size, goes.
 * A figure takes the role its line stands in, found by the nearest element
 * round it in the file that names a role:
 *
 *   in a type-meta line      mono-figure  ->  type-code num leading-none
 *                            (the mono at 13, as it drew; `font-medium`
 *                            kept where the line is at 500, since the
 *                            role's shorthand sets 400; `leading-none` so
 *                            the line keeps its own height)
 *   in a type-label or
 *   type-body line           mono-figure  ->  num
 *                            (text that is no code stays in the sans,
 *                            tabular; a bare `<span>` whose line already
 *                            says `num` is unwrapped)
 *
 * A figure whose line's role the file does not name (a snippet, a kit
 * part's look, a component in several lines) goes to the dry run's
 * leftovers. Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  lineAt,
  model as modelLib,
  modelOf,
  read,
  Tally,
} from "./lib/lint-sites";

const ROLE = /\btype-(meta|label|body|code|title|kpi)\b/u;
const CLASS_ATTR = /\bclass=(["'])([^"']*)\1/u;
const tally = new Tally();
const edits = new Edits();

interface Node {
  attributes?: { type: string; name: string; start: number; end: number }[];
  end: number;
  fragment?: { nodes: Node[] };
  name: string;
  start: number;
  type: string;
}

const openTag = (text: string, node: Node) =>
  text.slice(node.start, text.indexOf(">", node.start) + 1);

/** The role of the line a figure stands in, the line's weight, and the element round it. */
const lineOf = (model: unknown, text: string, node: Node) => {
  let medium = false;
  let parent: Node | null = null;
  for (
    let up = modelLib.parentOf(model, node) as Node | null;
    up;
    up = modelLib.parentOf(model, up)
  ) {
    if (up.type === "SnippetBlock") {
      break;
    }
    if (up.type !== "RegularElement" && up.type !== "Component") {
      continue;
    }
    parent ??= up;
    const upOpen = openTag(text, up);
    medium ||= /\bfont-medium\b/u.test(upOpen);
    const m = ROLE.exec(upOpen);
    if (m) {
      return { role: m[1] ?? null, medium, parent };
    }
  }
  return { role: null, medium, parent };
};

for (const file of dashboardFiles()) {
  if (!file.endsWith(".svelte")) {
    continue;
  }
  const text = read(file);
  if (!text.includes("mono-figure")) {
    continue;
  }
  const model = modelOf(file);
  modelLib.eachNode(model, (node: Node) => {
    if (node.type !== "RegularElement") {
      return;
    }
    const open = openTag(text, node);
    const attr = CLASS_ATTR.exec(open);
    const classes =
      attr?.[2] ??
      (open.includes('"mono-figure') || open.includes(" mono-figure")
        ? open
        : "");
    if (!/(?:^|[\s"'])mono-figure(?=$|[\s"'])/u.test(classes)) {
      return;
    }
    const at = node.start + open.indexOf("mono-figure");
    const { role, medium: lineMedium, parent } = lineOf(model, text, node);
    const medium = lineMedium || /\bfont-medium\b/u.test(open);
    const place = `${file}:${lineAt(text, at)}`;
    if (role === "meta") {
      const to = `type-code num leading-none${medium && !/\bfont-medium\b/u.test(open) ? " font-medium" : ""}`;
      edits.add(file, { start: at, end: at + "mono-figure".length, text: to });
      tally.count("mono-figure (meta line)", to);
      return;
    }
    if (role === "label" || role === "body") {
      const bare = open.replace(/\s+>$/u, ">") === '<span class="mono-figure">';
      const lineNum =
        parent && /\b(?:num|tabular-nums)\b/u.test(openTag(text, parent));
      if (bare && lineNum) {
        const whole = text.slice(node.start, node.end);
        const close =
          node.start + (/<\/span\s*>$/u.exec(whole)?.index ?? whole.length);
        edits.add(file, {
          start: node.start,
          end: node.start + open.length,
          text: "",
        });
        edits.add(file, { start: close, end: node.end, text: "" });
        tally.count(
          `mono-figure (${role} line, its line tabular)`,
          "(span unwrapped)"
        );
        return;
      }
      edits.add(file, {
        start: at,
        end: at + "mono-figure".length,
        text: "num",
      });
      tally.count(`mono-figure (${role} line)`, "num");
      return;
    }
    tally.leave(place, "its line's role is not in this file");
  });
}

tally.print("mono-figure");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
