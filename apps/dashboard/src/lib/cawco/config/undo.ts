import { detach } from "@cawco/core/detach";
import type { Deleted } from "@cawco/core/fleet";
import { configureWords } from "@cawco/core/words/configure";
import { toast } from "#lib/platform/toasts.js";
import { SECTIONS } from "./sections";
import { type RowOf, restore, type TrashKind } from "./unrestored.svelte";

export type { Deleted } from "@cawco/core/fleet";

/**
 * The toast after a config item's delete, which goes through at once, with
 * nothing asked first (JOURNEY.md Flow 5: "an undo affordance after the fact
 * rather than a confirm dialog before it"): the house toast with Undo for as
 * long as it stands. The toast pauses under a pointer and in a hidden tab,
 * so it is closed when the hub's window runs out, never offering an Undo
 * the hub can no longer honour. Undo puts the item back and hands it to
 * `land`, which puts its row back where it stood. A refused Undo is never
 * a toast: it is said on `where.section`, the list the row stood in
 * (SectionFrame, unrestored.svelte.ts), with Try again, through a reload.
 */
export function offerUndo<K extends TrashKind>(
  kind: K,
  id: string,
  words: string,
  deleted: Deleted,
  land: (row: RowOf<K>) => void,
  where: { section: string; name: string },
  reread: () => void
): void {
  const runsOut = setTimeout(() => toast.dismiss(id), deleted.restorableForMs);
  const settled = () => clearTimeout(runsOut);
  // The one toast the dashboard keeps (DESIGN.md, The Work Outlives Its
  // Surface Rule): it carries no failure, only the Undo of a delete that
  // went through, and a refused Undo is said on the section.
  toast(words, {
    id,
    // Led by the glyph of the section the item stood in: what was deleted.
    icon: SECTIONS.find((one) => `/config/${one.slug}` === where.section)?.icon,
    action: {
      label: configureWords.undo,
      onClick: () => {
        settled();
        detach(restore(kind, id, deleted, where, land, reread), "restore");
      },
    },
    onDismiss: settled,
    onAutoClose: settled,
  });
}
