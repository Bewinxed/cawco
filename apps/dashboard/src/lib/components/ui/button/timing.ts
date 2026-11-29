/**
 * A confirm button's two clocks, its own and on no shared scale: it stays
 * armed for its second press for four loops (its rim's countdown runs the
 * same, design.css `animate-run-out`), and the end of its work, a drawn
 * check or cross, stays shown for two before it settles back.
 */
import { dur } from "#lib/platform/motion/curves.svelte.js";

/** How long a first press arms the button, in ms. @browser */
export const armMs = (): number => dur("--duration-loop") * 4;
/** How long the end of its work stays shown, in ms. @browser */
export const holdMs = (): number => dur("--duration-loop") * 2;
