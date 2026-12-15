/** A Tailwind class as it is written, read with no design system: its variants, its base, and the utility it names. */

const BANG = /^!|!$/gu;

/** A class's base: the class without its variants (`desk:hover:p-3!` → `p-3!`), split at the top level. */
export const baseOf = (
  candidate: string
): { base: string; variants: string } => {
  let depth = 0;
  let cut = -1;
  for (let at = 0; at < candidate.length; at += 1) {
    const c = candidate[at];
    if (c === "[" || c === "(") {
      depth += 1;
    } else if (c === "]" || c === ")") {
      depth -= 1;
    } else if (c === ":" && depth === 0) {
      cut = at;
    }
  }
  return {
    base: candidate.slice(cut + 1),
    variants: candidate.slice(0, cut + 1),
  };
};

/** The name a class is written by, without variants or `!`. */
export const utilityName = (candidate: string): string =>
  baseOf(candidate).base.replace(BANG, "");

/** Whether a class is written by utility `utility`, a functional one's (`tab-*`) by its prefix. */
export const isWrittenBy = (candidate: string, utility: string): boolean =>
  utility.endsWith("-*")
    ? utilityName(candidate).startsWith(utility.slice(0, -1))
    : utilityName(candidate) === utility;
