// biome-ignore-all lint/performance/useTopLevelRegex: a one-shot codemod, run by hand, never on a hot path.
/**
 * `bun scripts/codemods/shares-to-roles.ts [--dry]`: every colour a
 * component laid at a share it picked (house/no-color-share, the owner,
 * 2026-12-09: "you're still handrolling tokens, unacceptable") takes the
 * role the theme declares for it (theme.css: a colour at a share is a role
 * of its own). A share maps to the role declared as that ink at that share,
 * or to the decided recipe for what the piece is (the owner's call,
 * 2026-12-10: "the decided recipe first … a faint rule is --color-line");
 * nothing snaps between shares.
 *
 *   bg-accent/20, /10      the coral wash, `highlight` (coral at 0.2)
 *   bg-accent/60           a streaming caret: the accent, solid
 *   outline-tx/10          an image's edge, `image-edge` (ink at 0.1)
 *   bg-bg/72               the veil (the ground at 0.72)
 *   outline-accent/35      the focus halo, `accent-halo` (coral at 0.35)
 *   border-ui-2/50, tx/5   a faint rule, `line`
 *   border-caution/40      an off-scale value's edge: the caution ink
 *   bg-tx/5 (a hover)      the hover fill, `ui`
 *   bg-ui/45 (chosen)      a chosen card's wash, the same `ui`
 *   decoration-current/35  a link's quiet underline, `line`
 *   fill|stroke-tx-2/55    spent usage, the faint ink `tx-3`
 *   placeholder text /50   a placeholder, the muted ink `tx-2`, as every
 *                          other field's placeholder
 *   bg-green/10, bg-red/10 a change's added and removed line, the label's
 *                          tint on its own ground (theme.css `-tint`)
 *   bg-(--c)/42, /22       an account lane's headroom and ghost bar,
 *                          `lane-headroom` and `lane-ghost` (theme.css)
 *   bg-tx-2/22             a clip kind with no label, `label-neutral-tint`
 *
 * And the one notice that drew its caution with a share (TuneFace's
 * refusal) becomes the kit's warning Alert, the notice recipe (ui/alert).
 *
 * Variants stay on the class they came with. Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  type Edit,
  Edits,
  handRolled,
  lineAt,
  modelOf,
  read,
  sitesOf,
  split,
  Tally,
} from "./lib/lint-sites";

const MAP: Record<string, string> = {
  "bg-accent/20": "bg-highlight",
  "bg-accent/10": "bg-highlight",
  "bg-accent/60": "bg-accent",
  "outline-tx/10": "outline-image-edge",
  "bg-bg/72": "bg-veil",
  "outline-accent/35": "outline-accent-halo",
  "border-ui-2/50": "border-line",
  "border-tx/5": "border-line",
  "border-caution/40": "border-caution",
  "bg-tx/5": "bg-ui",
  "bg-ui/45": "bg-ui",
  "decoration-current/35": "decoration-line",
  "fill-tx-2/55": "fill-tx-3",
  "stroke-tx-2/55": "stroke-tx-3",
  "text-current/50": "text-tx-2",
  "bg-green/10": "bg-label-green-tint",
  "bg-red/10": "bg-label-red-tint",
  // The class reader's second reach (2026-12-10): a lane's own colour at
  // its headroom's and its ghost's share, and a clip kind with no label of
  // its own on the neutral label's tint, as every other kind is on its own.
  "bg-(--c)/42": "bg-lane-headroom",
  "bg-(--c)/22": "bg-lane-ghost",
  "bg-tx-2/22": "bg-label-neutral-tint",
};

/** Whole-text rewrites no class map can make: a notice becomes the kit's. */
const ONE_OFFS: { file: string; from: string; to: string; why: string }[] = [
  {
    file: "src/lib/cawco/graph/tune/TuneFace.svelte",
    from: `    <p
      class="mark-line m-0 flex min-w-0 items-start gap-space-2 rounded-sm border border-caution/30 bg-bg-2 px-space-2 py-space-2 type-meta text-caution text-pretty"
      role="status"
    >
      <IconWarningTriangle class="size-icon-16 flex-none" data-box />
      <span class="min-w-0 wrap-anywhere">{session.refusal}</span>
    </p>`,
    to: `    <Alert role="status" variant="warning">
      <AlertTitle>{session.refusal}</AlertTitle>
    </Alert>`,
    why: "a caution notice: the kit's warning Alert",
  },
  {
    file: "src/lib/cawco/graph/tune/TuneFace.svelte",
    from: `  import { Button } from "#lib/components/ui/button/index.js";\n`,
    to: `  import { Alert, AlertTitle } from "#lib/components/ui/alert/index.js";\n  import { Button } from "#lib/components/ui/button/index.js";\n`,
    why: "its import",
  },
  {
    file: "src/lib/cawco/graph/tune/TuneFace.svelte",
    from: "    IconTuneLinear,\n    IconWarningTriangle,\n",
    to: "    IconTuneLinear,\n",
    why: "the glyph the Alert's tile now draws",
  },
];

const tally = new Tally();
const edits = new Edits();
/** Each one-off's range, so a class inside it is the one-off's. */
const covered = new Map<string, [number, number][]>();

for (const one of ONE_OFFS) {
  const text = read(one.file);
  if (text.includes(one.to)) {
    continue;
  }
  const start = text.indexOf(one.from);
  if (start < 0) {
    tally.leave(one.file, `one-off not found: ${one.why}`);
    continue;
  }
  const edit: Edit = { start, end: start + one.from.length, text: one.to };
  edits.add(one.file, edit);
  covered.set(one.file, [
    ...(covered.get(one.file) ?? []),
    [edit.start, edit.end],
  ]);
  tally.count("one-off", one.why);
}

const inOneOff = (file: string, at: number) =>
  (covered.get(file) ?? []).some(([s, e]) => s <= at && at < e);

for (const file of dashboardFiles()) {
  const found: { start: number; end: number }[] = handRolled.colorShares(
    modelOf(file)
  );
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const at = new Set(
    found.map((f) => f.start).filter((s) => !inOneOff(file, s))
  );
  for (const site of sitesOf(file)) {
    for (const entry of site.entries) {
      if (!at.has(entry.start)) {
        continue;
      }
      const { base, variants } = split(entry.name);
      const to = MAP[base];
      const place = `${file}:${lineAt(text, entry.start)} ${entry.name}`;
      at.delete(entry.start);
      if (!to) {
        tally.leave(place, "no role holds this share");
        continue;
      }
      tally.count(base, to);
      edits.add(file, {
        start: entry.start,
        end: entry.end,
        text: [...variants, to].join(":"),
      });
    }
  }
  for (const start of at) {
    tally.leave(`${file}:${lineAt(text, start)}`, "not in a class list");
  }
}

tally.print("shares-to-roles");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
