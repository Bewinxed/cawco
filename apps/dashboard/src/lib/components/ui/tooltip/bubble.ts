import { tv } from "#lib/utils.js";

/**
 * A tooltip's bubble (theme.css `tip`): the page's own scheme one level
 * above the surface it names, meta type, 8px radius; the kit tooltip's
 * (tooltip-content) and any label that floats beside what it names on a
 * clock of its own (a mention's tip in a field, a rail's one label).
 */
export const tipBubbleVariants = tv({
  base: "rounded-sm tip type-meta",
});
