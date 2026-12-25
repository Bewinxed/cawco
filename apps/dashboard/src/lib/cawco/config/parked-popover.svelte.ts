/**
 * A write popover whose work belongs to the hub (DESIGN.md, The Work
 * Outlives Its Surface Rule): ×, Esc or a press outside put it away into
 * the row its ask made, which carries it back; a reload opens it again as
 * it was (`draft`). It may stand in the section's header ("head") and in
 * an empty group's action, named by its group: once the page has said which
 * of those it holds, the header takes one whose own is not among them.
 */
import { onMount } from "svelte";
import type { z } from "zod";
import { cameBack, closeInto } from "#lib/platform/motion/share.svelte.js";
import { TabDraft } from "../tab-draft.svelte";

/**
 * What every such popover keeps: open or not; where it was opened from
 * ("head", or an empty group's name); the hub's row its ask went on in,
 * until it lands; and why the hub refused the ask itself (no row to carry
 * it).
 */
type Held = z.ZodObject<{
  open: z.ZodBoolean;
  at: z.ZodString;
  asked: z.ZodNullable<z.ZodString>;
  refused: z.ZodNullable<z.ZodString>;
}>;

/** The row named `name` on the page: what a popover opens beside and closes into. */
export const rowOf = (name: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-row-name="${CSS.escape(name)}"]`);

export class ParkedPopover<S extends Held> {
  readonly draft: TabDraft<S>;
  /** The row it is reopened from, which it opens beside and closes into. */
  fromRow = $state<HTMLElement | null>(null);

  /** The seats mounted, any place: the draft is kept while there is one. */
  #seats = 0;
  #release = (): void => undefined;

  constructor(key: string, shape: S, blank: () => z.output<S>) {
    this.draft = new TabDraft(key, shape, blank);
  }

  /** A seat is mounted: the draft is kept until the last one goes. Returns its leaving. */
  seated(): () => void {
    if (this.#seats === 0) {
      this.#release = this.draft.keep();
    }
    this.#seats += 1;
    return () => {
      this.#seats -= 1;
      if (this.#seats === 0) {
        this.#release();
      }
    };
  }

  /** One press on its row: the popover again, where it was, beside that row. */
  reopen(row: HTMLElement | null): void {
    this.fromRow = row;
    this.draft.value.open = true;
  }
}

/** One popover on the page, at `where`: made as its component starts. */
export class PopoverSeat<S extends Held> {
  readonly #parked: ParkedPopover<S>;
  readonly #where: () => string;
  readonly #groups: () => readonly string[] | null;
  surface = $state<HTMLElement | null>(null);
  /** Mounted: the server, which draws it shut, never read the tab's draft. */
  #mounted = $state(false);
  /**
   * It stands open here: where it was opened, or in the header when the
   * page holds no such place. While the page has yet to say (`groups` null)
   * it stands nowhere, and then opens once, in its place.
   */
  readonly open = $derived.by(() => {
    const held = this.#parked.draft.value;
    const where = this.#where();
    const groups = this.#groups();
    return (
      this.#mounted &&
      held.open &&
      (held.at === where ||
        (where === "head" && groups !== null && !groups.includes(held.at)))
    );
  });

  /**
   * `groups`: the empty groups on the page whose action it is too, null
   * until the page knows (its list is still being read).
   */
  constructor(
    parked: ParkedPopover<S>,
    where: () => string,
    groups: () => readonly string[] | null
  ) {
    this.#parked = parked;
    this.#where = where;
    this.#groups = groups;
    onMount(() => {
      const leave = parked.seated();
      this.#mounted = true;
      return leave;
    });
    // Taken by the header, it is the header's from then on: a list read at
    // last, or a group emptied again, does not move it while it stands open.
    $effect.pre(() => {
      if (this.open) {
        parked.draft.value.at = where();
      }
    });
    // Opened again while its flight still runs (its trigger, or the row's
    // Open): it turns back from where it is drawn.
    $effect.pre(() => {
      if (this.open && this.surface) {
        cameBack(this.surface);
      }
    });
  }

  /**
   * Closes at once, and the surface travels into `row` as it goes (The One
   * Object Rule): bits-ui keeps a closed surface drawn until its animations
   * end, the flight among them. The close never waits on the flight, so a
   * reload or a press made during it finds the popover already shut.
   */
  closeOnto(row: HTMLElement | null): void {
    if (this.surface && row) {
      closeInto(this.surface, row);
    }
    this.#parked.draft.value.open = false;
    this.#parked.fromRow = null;
  }

  /**
   * ×, Esc or a press outside: the popover goes, the work stays. With a row
   * to follow it travels into that row; with none, into its trigger.
   */
  setOpen = (next: boolean): void => {
    const held = this.#parked.draft.value;
    if (next) {
      held.at = this.#where();
      held.open = true;
      return;
    }
    this.closeOnto(held.asked === null ? null : rowOf(held.asked));
  };
}
