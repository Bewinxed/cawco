/**
 * `bun scripts/codemods/focus-to-recipe.ts [--dry]`: every focus feature
 * code drew by hand (house/focus-by-recipe) takes the recipe (the owner's
 * picks, 2026-11-24, theme.css `focus-halo`): a control, a link or a card
 * shows its edge in coral and the halo round it (`focus-halo`); a row shows
 * its highlight fill (`focus-fill`); a text field shows its caret (DESIGN.md,
 * The Caret Rule), so a field's own focus edge or fill goes.
 *
 *   focus-visible:outline-* on the element    focus-halo, or focus-fill on a row
 *   focus:border-accent, focus:bg-ui (a field) dropped: its caret shows it
 *
 * A ring drawn on a pseudo-element a covering link spans (`after:`,
 * `before:`) or under another state (`aria-pressed:`) goes to the dry run's
 * leftovers: its card or row takes the recipe by hand. Safe to run twice.
 */
import {
  dashboardFiles,
  dry,
  Edits,
  focusByHand,
  lineAt,
  modelOf,
  read,
  sitesOf,
  split,
  Tally,
} from "./lib/lint-sites";

/** The rows among them, which show focus as their fill. */
const ROWS = new Set([
  "src/lib/cawco/accounts/AccountListRow.svelte",
  "src/lib/cawco/preview/PinRow.svelte",
]);
/** A field's own focus, which its caret replaces. */
const FIELD = /^(?:focus:border-accent|focus:bg-ui)$/u;
const FOCUS = /^(?:focus|focus-visible|focus-within)$/u;

const tally = new Tally();
const edits = new Edits();

for (const file of dashboardFiles()) {
  const found = focusByHand(modelOf(file), { file }) as { start: number }[];
  if (found.length === 0) {
    continue;
  }
  const text = read(file);
  const at = new Set(found.map((f) => f.start));
  for (const site of sitesOf(file)) {
    const hand = site.entries.filter((e) => at.has(e.start));
    if (hand.length === 0) {
      continue;
    }
    for (const e of hand) {
      at.delete(e.start);
    }
    const place = `${file}:${lineAt(text, hand[0]?.start ?? 0)}`;
    const drop = (e: { start: number; end: number }) => {
      const start = text[e.start - 1] === " " ? e.start - 1 : e.start;
      edits.add(file, { start, end: e.end, text: "" });
    };
    if (hand.every((e) => FIELD.test(e.name))) {
      for (const e of hand) {
        tally.count(e.name, "dropped: a field's caret shows its focus");
        drop(e);
      }
      continue;
    }
    const onElement = hand.every((e) => {
      const { variants } = split(e.name);
      return variants.length === 1 && FOCUS.test(variants[0] ?? "");
    });
    if (!onElement) {
      tally.leave(
        place,
        `${hand.map((e) => e.name).join(" ")}: a ring on a pseudo-element or under a state, by hand`
      );
      continue;
    }
    const recipe = ROWS.has(file) ? "focus-fill" : "focus-halo";
    const [first, ...rest] = hand;
    if (!first) {
      continue;
    }
    tally.count(hand.map((e) => e.name).join(" "), recipe);
    edits.add(file, { start: first.start, end: first.end, text: recipe });
    for (const e of rest) {
      drop(e);
    }
  }
}

tally.print("focus-to-recipe");
if (!dry) {
  console.log(`\nwrote ${edits.write()} file(s)`);
}
