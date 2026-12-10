/**
 * Floats opened inside a card (Component Story Format
 * 3, live components): each renders where it opens, in the top layer, and
 * stands two steps above the card it opened in (theme.css `surface`), with
 * no script deciding its level.
 */
import FloatsFrame from "./floats-frame.svelte";

export default {
  title: "Kit/Floats in a card",
  component: FloatsFrame,
};

/** A popover open from a card's button on the page. */
export const PopoverInCard = { args: { float: "popover" } };

/** A menu open from a card's button on the page. */
export const MenuInCard = { args: { float: "menu" } };

/** A tooltip open on a card's button on the page. */
export const TooltipInCard = { args: { float: "tooltip" } };

/** A dialog opened from a card, a menu open inside it. */
export const MenuInDialog = { args: { float: "dialog" } };
