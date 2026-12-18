/**
 * The markdown surface every rendered document shares — chat messages and the
 * project home's docs rail — so a README reads exactly like an assistant reply.
 *
 * Its `pre` and `code` dressing goes through Typography's own element
 * modifiers (`prose-pre:`, `prose-code:`) and the theme's `prose-chip:` for
 * inline code, written in the same form, so a `.not-prose` subtree (a fence's
 * code well) is left alone, as Typography leaves it.
 *
 * Inline code is its chip, not its markdown: Typography's backticks around it
 * are off, and it is set in the code role (the mono face), as a fence's code
 * is; set in the meta role it took the words' face. The chip is one box on the line (inline-block, capped at the
 * line): a token that fits moves to the next line whole, never split at a
 * hyphen, and only one longer than a whole line wraps inside it. In a
 * table's cell it breaks only where it would overflow (`break-word`, not
 * `anywhere`): `anywhere` made each letter a place the table could narrow
 * its column to, so a cell's code stood a letter a line ("refun / d /
 * windo / w"), where the table should keep its words and scroll. A cell
 * stands a step (`items`) from its neighbours and its rules, the first and
 * last columns flush with the words round the table, where Typography's
 * own padding (0.67em, 1em) stood off the spacing steps.
 */
export const PROSE =
  "prose prose-sm max-w-none wrap-break-word prose-pre:overflow-x-auto fold-flat prose-pre:rounded-sm prose-pre:code-well prose-pre:text-tx prose-code:type-code prose-code:text-tx prose-code:before:content-none prose-code:after:content-none prose-chip:inline-block prose-chip:max-w-full prose-chip:rounded-xs prose-chip:recess prose-chip:px-inside prose-chip:wrap-anywhere [&_:is(td,th)_code]:wrap-break-word prose-th:p-items prose-td:p-items [&_:is(td,th):first-child]:ps-0 [&_:is(td,th):last-child]:pe-0";
