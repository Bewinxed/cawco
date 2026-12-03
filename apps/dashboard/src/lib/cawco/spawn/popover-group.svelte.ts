/**
 * Sibling popovers that share one surface. Each NsPopover inside an
 * NsPopoverGroup registers its trigger and content here instead of owning a
 * popover; the group renders the single open one, so moving from one trigger
 * to the next retargets that surface rather than closing it and opening another.
 */

import { getContext, type Snippet, setContext, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { MediaQuery } from "svelte/reactivity";
import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
import { markMenuEnds } from "#lib/components/ui/menu-item/index.js";
import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
import { numberOf } from "#lib/platform/motion/curves.svelte.js";
import { browser } from "$app/env";

const phone = new MediaQuery(PHONE_QUERY);

/**
 * A popover's inset from the screen's edge, the kit popover's rule: the
 * screen's margin on a phone, the pages' gutter past it. Read in the
 * browser, where it opens.
 */
export const screenInset = (): number =>
  browser
    ? numberOf(phone.current ? "--spacing-space-3" : "--spacing-space-4")
    : 0;

export interface PopoverMember {
  readonly align: "start" | "end" | "center";
  readonly children: Snippet;
  readonly gap: number;
  readonly id: string;
  readonly label?: string;
  readonly onchange: (open: boolean) => void;
  /**
   * Where focus goes as the surface closes, when not back to the trigger:
   * true when it placed focus itself.
   */
  readonly onclosefocus?: () => boolean;
  readonly open: boolean;
  /**
   * Its content is built while the page is idle, before any press opens it
   * (NsPopoverGroup): one whose content takes long to build (the location
   * chip's repository list and owner strip) opens on the next frame.
   */
  readonly prebuild?: boolean;
  /** The rows the surface's hover ghost glides between (components/ui/highlight). */
  readonly rows?: string;
  /** The picked row, which the surface's selection pill stands under (components/ui/highlight `selected`). */
  readonly selected?: string;
  /** The surface is as tall as its room allows, past the form's cap (glide-popover `height`). */
  readonly tall?: boolean;
  readonly trapFocus: boolean;
  readonly trigger: HTMLElement | null;
  readonly width: PopoverWidth;
}

/** A surface's width: pixels, or a CSS length such as a token's `var(--c-…)`. */
export type PopoverWidth = number | string;

/** `width` as the surface's `--ns-pop-width` value. */
export const popoverWidth = (width: PopoverWidth): string =>
  typeof width === "number" ? `${width}px` : width;

export class PopoverGroup {
  members = $state.raw<PopoverMember[]>([]);

  /** Called from an effect; reading the list must not make it a dependency. */
  add(member: PopoverMember) {
    this.members = [...untrack(() => this.members), member];
    return () => {
      this.members = this.members.filter((item) => item !== member);
    };
  }

  /**
   * `member` is opening: every other open member closes first. Members can
   * keep their open state in different places (the dialog's chips in one,
   * the model row's tool chips in another), and the surface shows only one.
   */
  opening(member: PopoverMember) {
    for (const other of this.members) {
      if (other !== member && other.open) {
        other.onchange(false);
      }
    }
  }
}

const KEY = Symbol("ns-popover-group");

export const providePopoverGroup = () => setContext(KEY, new PopoverGroup());

/** The group around this component, when there is one. */

export const popoverGroup = () => getContext<PopoverGroup | undefined>(KEY);

/**
 * A popover surface's rows: the kit's menu rows, its end rows marked so they
 * take the surface's curve (ui/menu-item `markMenuEnds`), on the surface's
 * one highlight (ui/highlight) when it names its rows.
 */
export function popoverRows(
  rows: string | undefined,
  look: { hovered?: string; selected?: string } = {}
): Attachment<HTMLElement> {
  return (node) => {
    const lit = rows ? highlight({ rows, ...look })(node) : undefined;
    const ends = markMenuEnds(node);
    return () => {
      lit?.();
      ends();
    };
  };
}
