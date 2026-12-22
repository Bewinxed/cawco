/**
 * Caw's floating panel on a desk (Shell, CawDeskPanel): open from the bar's
 * Ask Caw, over any screen (tsk-710, the owner: "still has to be a
 * floating panel, caw's context is overarching").
 */
export const cawPanel = $state({ open: false });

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
