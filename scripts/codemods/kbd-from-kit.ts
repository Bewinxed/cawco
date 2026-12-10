/**
 * `bun scripts/codemods/kbd-from-kit.ts [--dry]`: a key's symbol draws
 * through the kit's Kbd (house/kbd-from-kit), in the house face:
 *
 *   <kbd class="…">↵</kbd>              <Kbd name="↵" />
 *   <kbd>esc</kbd>                      <Kbd name="Esc" />
 *
 * The key's text becomes its `name` (ui/kbd keys.ts reads `↵`, `←`, `→`,
 * `Esc`), the classes go (the kit draws the key), and the file imports Kbd
 * once. A `<kbd>` holding more than one plain word goes to the dry run's
 * leftovers. Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  elements,
  lineAt,
  modelOf,
  read,
  Tally,
} from "./lib/lint-sites";

const IMPORT = `import { Kbd } from "#lib/components/ui/kbd/index.js";`;
/** A key's word as keys.ts names it. */
const NAMES: Record<string, string> = { esc: "Esc", enter: "Enter" };
const KBD = /<kbd\b[^>]*>([^<]*)<\/kbd>/uy;
const SCRIPT = /<script lang="ts">\n/u;

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const found = elements.kbdByHand(modelOf(file), { file }) as {
    start: number;
  }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  for (const { start } of found) {
    KBD.lastIndex = start;
    const m = KBD.exec(text);
    const key = m?.[1]?.trim() ?? "";
    if (!m || key === "" || /\s/u.test(key)) {
      tally.leave(`${file}:${lineAt(text, start)}`, "no one key in it");
      continue;
    }
    const name = NAMES[key.toLowerCase()] ?? key;
    tally.count(`<kbd>${key}</kbd>`, `<Kbd name="${name}" />`);
    edits.add(file, {
      start,
      end: start + m[0].length,
      text: `<Kbd name="${name}" />`,
    });
  }
  if (!text.includes(IMPORT)) {
    const script = SCRIPT.exec(text);
    if (script) {
      const at = script.index + script[0].length;
      edits.add(file, { start: at, end: at, text: `  ${IMPORT}\n` });
    } else {
      tally.leave(file, "no instance script to import Kbd in");
    }
  }
}

tally.print("kbd-from-kit");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
