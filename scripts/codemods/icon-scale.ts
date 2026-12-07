// biome-ignore-all lint/performance/useTopLevelRegex: a one-shot codemod, run by hand, never on a hot path.
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: a one-shot codemod that walks a file's markup in one pass; run by hand.
/**
 * `bun scripts/codemods/icon-scale.ts`: every icon draws on the house's three
 * steps, 16, 20 and 24px (the owner, 2026-12-07: "many icons are drawn in non
 * standard sizes"), the `--spacing-icon-16`, `--spacing-icon-20` and
 * `--spacing-icon-24` tokens of theme.css. Safe to run twice (the second run
 * changes nothing). `--dry` counts and writes nothing.
 *
 *   1. The old tokens move onto the steps wherever a utility or a custom
 *      property names them (after a hyphen: `size-icon-md`,
 *      `--spacing-icon-sm`, `mark-h-icon-lg`), so the kit's Button sizes
 *      (`size="icon-sm"`) and prose stay: `icon-sm` (12px) and `icon-md`
 *      (16px) go to 16, `icon-lg` (20px) to 20.
 *   2. The sizes written beside the scale, one by one: each icon, glyph box
 *      or mark size off it (18px, 14px, 11px, a fraction, a cap height), to
 *      the step its role takes, and the box worked out from it with it.
 *   3. An icon standing straight in a kit part that sizes its glyph (Button,
 *      BarItem, Badge, InputGroup.Button: their `--mark-size`) loses the size
 *      it was given, so the part's own step draws it (DESIGN.md's pairing:
 *      a control's glyph is its control's, never the call site's).
 *
 * Prints how many uses moved from each old size to each new one.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, repoFiles } from "../lib/repo-files";

const dry = process.argv.includes("--dry");
const { parse } = (await import(
  join(ROOT, "apps/dashboard/node_modules/svelte/src/compiler/index.js")
)) as typeof import("svelte/compiler");

const FILES = [
  ...repoFiles(["apps/dashboard/src"]).filter((f) =>
    /\.(svelte|ts|css)$/u.test(f)
  ),
  "packages/agent/src/stage-host/canvas/page-style.ts",
  "packages/preview/src/overlay/tune-marks.ts",
  "packages/hub/skills/decision-page/kit/page.css",
];

const moved = new Map<string, number>();
const count = (from: string, to: string, n = 1) => {
  const key = `${from} -> ${to}`;
  moved.set(key, (moved.get(key) ?? 0) + n);
};

/* ---- 1. the tokens -------------------------------------------------------- */

const STEP = { sm: "16", md: "16", lg: "20" } as const;
const OLD_PX = { sm: "12px", md: "16px", lg: "20px" } as const;
/** A token named by a utility or a custom property: a hyphen before it. */
const TOKEN = /(?<=-)icon-(sm|md|lg)\b/gu;

const tokens = (text: string): string =>
  text.replace(TOKEN, (_whole, size: keyof typeof STEP) => {
    count(OLD_PX[size], `${STEP[size]}px`);
    return `icon-${STEP[size]}`;
  });

/* ---- 2. the sizes beside the scale ---------------------------------------- */

interface OneOff {
  file: string;
  from: string;
  now: string;
  /** How many times `from` stands in the file (1 when left out). */
  times?: number;
  to: string;
  /** The old size and the new, for the tally. */
  was: string;
}

const ONE_OFFS: OneOff[] = [
  // The context meter's compact glyph: 16 written as a spacing step.
  {
    file: "apps/dashboard/src/lib/cawco/ContextMeter.svelte",
    from: '<IconCompact class="size-space-4" />',
    to: '<IconCompact class="size-icon-16" />',
    was: "16px (space-4)",
    now: "16px",
    times: 2,
  },
  {
    file: "apps/dashboard/src/lib/cawco/transcript/NoticeRun.svelte",
    from: 'class="flex-none size-space-4"',
    to: 'class="flex-none size-icon-16"',
    was: "16px (space-4)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/PeekPane.svelte",
    from: '<OsMark class="size-space-4"',
    to: '<OsMark class="size-icon-16"',
    was: "16px (space-4)",
    now: "16px",
  },
  // A machine row's glyph box, 16 either way.
  {
    file: "apps/dashboard/src/lib/cawco/MachinesList.svelte",
    from: 'const glyphBox = $derived(rail ? "w-space-4" : "w-icon-16");',
    to: 'const glyphBox = "w-icon-16";',
    was: "16px (space-4)",
    now: "16px",
  },
  // A record's note mark: an 11px person in a 17px tile, now the 16 step
  // in a tile the 20 step tall, the note's first line.
  {
    file: "apps/dashboard/src/lib/cawco/decisions/RecordCard.svelte",
    from: 'class="flex size-4.25 flex-none',
    to: 'class="flex size-icon-20 flex-none',
    was: "17px (tile)",
    now: "20px (tile)",
  },
  {
    file: "apps/dashboard/src/lib/cawco/decisions/RecordCard.svelte",
    from: '<IconUser class="size-2.75" />',
    to: '<IconUser class="size-icon-16" />',
    was: "11px",
    now: "16px",
  },
  // A member's face holds its glyph at the step its words take: the 24
  // step on a face that sets its initials as a title, 16 on the rest.
  {
    file: "apps/dashboard/src/lib/cawco/decides/MemberFace.svelte",
    from: '<IconToolGeneric class="size-3/5" />',
    to: '<IconToolGeneric class={size > 28 ? "size-icon-24" : "size-icon-16"} />',
    was: "60% of the face",
    now: "16px or 24px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/decides/MemberFace.svelte",
    from: '<IconUser class="size-3/5" />',
    to: '<IconUser class={size > 28 ? "size-icon-24" : "size-icon-16"} />',
    was: "60% of the face",
    now: "16px or 24px",
  },
  // The bar's sidebar toggle: 20 on a desk, 18 under one.
  {
    file: "apps/dashboard/src/lib/cawco/Shell.svelte",
    from: '<IconSidebar class="size-icon-20 max-desk:size-4.5" />',
    to: '<IconSidebar class="size-icon-20" />',
    was: "18px",
    now: "20px",
  },
  // An agent's dot tile is the 16 step (scripts/dot-matrix.ts `TILE.dot`):
  // the boxes that held its 18px take the step.
  {
    file: "apps/dashboard/src/lib/cawco/transcript/DelegateTray.svelte",
    from: "mark-icon grid size-4.5 flex-none place-items-center mark-size-4.5",
    to: "mark-icon grid size-icon-16 flex-none place-items-center mark-size-icon-16",
    was: "18px (agent tile)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/turn/Who.svelte",
    from: "lead-mark size-4.5 rounded-xs",
    to: "lead-mark size-icon-16 rounded-xs",
    was: "18px (agent tile)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/workspace/SessionStatus.svelte",
    from: '<span class="grid size-4.5 flex-none place-items-center" data-box',
    to: '<span class="grid size-icon-16 flex-none place-items-center" data-box',
    was: "18px (agent tile)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/SessionRow.svelte",
    from: '"calc((var(--spacing-control-lg) - calc(var(--spacing) * 4.5)) / 2 + var(--spacing-space-1))"',
    to: '"calc((var(--spacing-control-lg) - var(--spacing-icon-16)) / 2 + var(--spacing-space-1))"',
    was: "18px (agent tile)",
    now: "16px",
    times: 2,
  },
  // A tree mark's box (TreeMark) and every formula that stands on it: the
  // 16 step, said as the spacing step it equals.
  {
    file: "apps/dashboard/src/lib/cawco/TreeMark.svelte",
    from: 'style:--size="var(--mark-size, var(--spacing-space-4))"',
    to: 'style:--size="var(--mark-size, var(--spacing-icon-16))"',
    was: "16px (space-4)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/SessionRow.svelte",
    from: "var(--mark-size, var(--spacing-space-4))",
    to: "var(--mark-size, var(--spacing-icon-16))",
    was: "16px (space-4)",
    now: "16px",
    times: 3,
  },
  {
    file: "apps/dashboard/src/design.css",
    from: "--tree-glyph: var(--spacing-space-4);",
    to: "--tree-glyph: var(--spacing-icon-16);",
    was: "16px (space-4)",
    now: "16px",
  },
  // A bar's symbols (BarItem), a glass bar's buttons and toggles: 18 to the
  // control step.
  {
    file: "apps/dashboard/src/lib/components/ui/bar-glass/bar-item.svelte",
    from: "[--mark-size:--spacing(4.5)] [&>[data-slot=bar-symbol]]:size-4.5",
    to: "[--mark-size:var(--spacing-icon-20)] [&>[data-slot=bar-symbol]]:size-icon-20",
    was: "18px",
    now: "20px",
  },
  {
    file: "apps/dashboard/src/lib/components/ui/bar-glass/bar-item.svelte",
    from: 'style:--count-glyph="calc(var(--spacing) * 4.5)"',
    to: 'style:--count-glyph="var(--spacing-icon-20)"',
    was: "18px",
    now: "20px",
  },
  {
    file: "apps/dashboard/src/lib/components/ui/button/button.svelte",
    from: "glass-item:[--mark-size:--spacing(4.5)]",
    to: "glass-item:[--mark-size:var(--spacing-icon-20)]",
    was: "18px",
    now: "20px",
    times: 2,
  },
  {
    file: "apps/dashboard/src/lib/components/ui/toggle/toggle.svelte",
    from: "glass-item:[--mark-size:--spacing(4.5)]",
    to: "glass-item:[--mark-size:var(--spacing-icon-20)]",
    was: "18px",
    now: "20px",
  },
  // An inline chip's mark: 14 to 16, its room worked out from it.
  {
    file: "apps/dashboard/src/lib/components/ui/chip/variants.ts",
    from: "[--chip-mark:calc(var(--spacing)*3.5)]",
    to: "[--chip-mark:var(--spacing-icon-16)]",
    was: "14px",
    now: "16px",
  },
  // A key's symbol at the cap height (about 11.5px at the meta size).
  {
    file: "apps/dashboard/src/lib/components/ui/kbd/kbd.svelte",
    from: '<IconKeySymbol class="size-(--icon-cap)"',
    to: '<IconKeySymbol class="size-icon-16"',
    was: "4cap/3",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/components/ui/chip/variants.ts",
    from: "[&>svg]:size-(--chip-mark)",
    to: "[&>svg]:size-icon-16",
    was: "14px",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/components/ui/chip/variants.ts",
    from: "session's live mark) is 14px (`--chip-mark`), centred on that line,",
    to: "session's live mark) is the 16 step (`--chip-mark`), centred on that line,",
    was: "14px (prose)",
    now: "16px (prose)",
  },
  // A segmented control's glyph, at its own `--icon`: the step itself.
  {
    file: "apps/dashboard/src/lib/components/ui/fluid-tabs/TabItem.svelte",
    from: '<Icon class="size-(--icon) flex-none" />',
    to: '<Icon class="size-icon-16 flex-none" />',
    was: "16px (--icon)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/components/ui/fluid-tabs/TabsList.svelte",
    from: " [--icon:var(--spacing-icon-16)]",
    to: "",
    was: "16px (--icon)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/ContextMeter.svelte",
    from: 'class="size-space-4 shrink-0"',
    to: 'class="size-icon-16 shrink-0"',
    was: "16px (space-4)",
    now: "16px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/transcript/AccountMoveDivider.svelte",
    from: 'class="flex-none size-space-4"',
    to: 'class="flex-none size-icon-16"',
    was: "16px (space-4)",
    now: "16px",
  },
  // A machine's sign-in result: a large mark, 36px, to the large step in
  // its 36px box.
  {
    file: "apps/dashboard/src/lib/cawco/MachineAuthStatus.svelte",
    from: '<IconSuccess class="size-control-md" />',
    to: '<IconSuccess class="size-icon-24" />',
    was: "36px",
    now: "24px",
  },
  {
    file: "apps/dashboard/src/lib/cawco/MachineAuthStatus.svelte",
    from: '<IconWarningTriangle class="size-control-md" />',
    to: '<IconWarningTriangle class="size-icon-24" />',
    was: "36px",
    now: "24px",
  },
  // The composer's Attach and Send: glyph-only controls, at the control
  // step, as the kit's `icon-composer` Button draws its glyph.
  {
    file: "apps/dashboard/src/lib/cawco/transcript/AttachButton.svelte",
    from: '<IconPlus class="size-icon-16" />',
    to: '<IconPlus class="size-icon-20" />',
    was: "16px (glyph-only control)",
    now: "20px",
    times: 2,
  },
  {
    file: "apps/dashboard/src/lib/components/ui/button/send.ts",
    from: "[&_svg]:size-icon-16",
    to: "[&_svg]:size-icon-20",
    was: "16px (glyph-only control)",
    now: "20px",
  },
  {
    file: "apps/dashboard/src/lib/components/ui/button/send.ts",
    from: " * the shell (its radius less the inset and the edge that seat it), its glyph\n * 16px. Its",
    to: " * the shell (its radius less the inset and the edge that seat it), its glyph\n * the control step, 20px. Its",
    was: "16px (prose)",
    now: "20px (prose)",
  },
  // The large spinner, a page's waiting mark.
  {
    file: "apps/dashboard/src/lib/components/ui/spinner/spinner.svelte",
    from: 'large: "size-6"',
    to: 'large: "size-icon-24"',
    was: "24px (size-6)",
    now: "24px",
  },
];

const oneOffs = (file: string, text: string): string => {
  let out = text;
  for (const o of ONE_OFFS.filter((x) => x.file === file)) {
    const times = out.split(o.from).length - 1;
    if (times === 0 && out.includes(o.to)) {
      continue;
    }
    if (times !== (o.times ?? 1)) {
      throw new Error(
        `${file}: expected ${o.times ?? 1} of ${JSON.stringify(o.from)}, found ${times}`
      );
    }
    out = out.replaceAll(o.from, o.to);
    count(o.was, o.now, times);
  }
  return out;
};

/* ---- 3. an icon a kit part sizes ------------------------------------------ */

/** Kit parts whose glyph is their `--mark-size`. */
const SIZERS = new Set(["Button", "BarItem", "Badge", "InputGroup.Button"]);
const ICON_NAME = /^Icon[A-Z]/u;
const SIZE_CLASS = /(?<=^|\s)size-icon-(16|20|24)(?=\s|$)/gu;

interface Node {
  attributes?: {
    type: string;
    name: string;
    value: true | { type: string; data?: string; start: number; end: number }[];
  }[];
  end: number;
  name?: string;
  start: number;
  type: string;
  [key: string]: unknown;
}

const kitSized = (file: string, text: string): string => {
  if (!file.endsWith(".svelte")) {
    return text;
  }
  const ast = parse(text, { modern: true }) as unknown as { fragment: Node };
  const cuts: { start: number; end: number; data: string }[] = [];
  const walk = (node: unknown, parent: Node | null) => {
    if (Array.isArray(node)) {
      for (const child of node) {
        walk(child, parent);
      }
      return;
    }
    if (!node || typeof node !== "object") {
      return;
    }
    const n = node as Node;
    if (typeof n.type !== "string") {
      return;
    }
    if (
      n.type === "Component" &&
      ICON_NAME.test(n.name ?? "") &&
      parent?.name &&
      SIZERS.has(parent.name)
    ) {
      const cls = n.attributes?.find(
        (a) => a.type === "Attribute" && a.name === "class"
      );
      const only =
        cls && Array.isArray(cls.value) && cls.value.length === 1
          ? cls.value[0]
          : undefined;
      if (only?.type === "Text" && SIZE_CLASS.test(only.data ?? "")) {
        cuts.push({ start: only.start, end: only.end, data: only.data ?? "" });
      }
      SIZE_CLASS.lastIndex = 0;
    }
    const element =
      n.type === "Component" || n.type === "RegularElement" ? n : parent;
    for (const [key, value] of Object.entries(n)) {
      if (key !== "metadata" && value && typeof value === "object") {
        walk(value, element);
      }
    }
  };
  walk(ast.fragment, null);
  let out = text;
  for (const cut of cuts.sort((a, b) => b.start - a.start)) {
    const kept = cut.data.replace(SIZE_CLASS, "").replace(/\s+/gu, " ").trim();
    count("a size on an icon its kit part sizes", "the part's step");
    out = `${out.slice(0, cut.start)}${kept}${out.slice(cut.end)}`;
  }
  // An emptied `class=""` goes with it.
  return out.replace(/(<Icon[A-Z]\w*[^>]*?)\s+class=""/gu, "$1");
};

/* ---- run ------------------------------------------------------------------ */

let changed = 0;
for (const file of FILES) {
  const path = join(ROOT, file);
  const before = readFileSync(path, "utf8");
  const after = kitSized(file, oneOffs(file, tokens(before)));
  if (after !== before) {
    changed += 1;
    if (!dry) {
      writeFileSync(path, after);
    }
  }
}

for (const [key, n] of [...moved].sort((a, b) => b[1] - a[1])) {
  console.log(`${String(n).padStart(4)}  ${key}`);
}
console.log(`${changed} files ${dry ? "would change" : "changed"}`);
