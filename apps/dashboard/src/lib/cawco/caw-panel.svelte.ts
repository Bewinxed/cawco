import { ComposerDraft } from "./transcript/composer-draft.svelte";

/**
 * Caw's floating panel on a desk (Shell, CawDeskPanel): open from the bar's
 * Ask Caw, over any screen (tsk-710, the owner: "still has to be a
 * floating panel, caw's context is overarching").
 */
export const cawPanel = $state({ open: false });

/**
 * What the person is saying to one project's Caw in the panel: its words
 * half-written, a send on its way, and why the last one was refused. The
 * panel is drawn only while open, so this stands outside it: put away and
 * opened again, or turned to another project and back, it is as it was left.
 */
class DeskAsk {
  readonly draft = new ComposerDraft();
  refused = $state<string | undefined>(undefined);
  sending = $state(false);
}

/** Each project's, from the first time the panel shows it. */
const asks = new Map<string, DeskAsk>();

/** The panel's {@link DeskAsk} for a project. */
export const deskAskOf = (projectId: string): DeskAsk => {
  const held = asks.get(projectId) ?? new DeskAsk();
  asks.set(projectId, held);
  return held;
};

/**
 * The panel's `onOpenAutoFocus`: with nothing to list, the focus goes to
 * what he says of it (CawPanel's empty block), its first thing; a composer
 * under it, the kit's first control, would raise a touch screen's keyboard.
 * With rows, the kit puts it on the first one's control. The frame after the
 * open, as the kit does: the panel is shown by then.
 */
export const toQuiet =
  (panel: () => HTMLElement | null) =>
  (event: Event): void => {
    const quiet = panel()?.querySelector<HTMLElement>(
      '[data-slot="caw-panel-empty"]'
    );
    if (quiet) {
      event.preventDefault();
      requestAnimationFrame(() => quiet.focus({ preventScroll: true }));
    }
  };
