// house/mono-in-code-role: the mono face comes with the code role
// (theme.css `type-code`: its size, weight, line, ligatures off and the
// set's code features), never by itself. A class that sets the family alone
// (`font-mono`, `font-(family-name:--font-mono)`, an arbitrary family naming
// --font-mono) keeps the size and weight of the sans role around it, and a
// mono at the sans's size runs about a fifth wider than the words beside it
// (the tool row's path, 2026-12-06).
//
// It reads feature code, as the house's other class rules do: the kit and
// the board's foundations draw the system itself, and their specimens and
// drawings show a face as a sample (the board's type specimen sets the mono
// at the size it is judged at; the kit's skeleton draws rows of Braille
// glyphs in the mono's even advance, no text a person reads). The kit's
// Input and Textarea, which set it by their `face="mono"`, stand there too.
//
// In feature code two places take the face alone: a field's typed text (an
// `<input>` or a `<textarea>`), which keeps the field's own size so iOS does
// not zoom into it (`text-input-floor`); and code shown at a title's or a
// KPI's size (`type-title font-mono`, a pairing code's `type-kpi
// font-mono`), which stands on its own line at its role's size, with no sans
// beside it to outrun (house/type-role gives code no size of its own past
// the code role).
import { sitesOf } from "./classes.mjs";
import { isFeature } from "./house-classes.mjs";
import { splitVariants } from "./tailwind.mjs";

const MONO_FAMILY =
  /^!?(?:font-mono|font-\(family-name:--font-mono\)|font-\[[^\]]*--font-mono[^\]]*\]|\[font-family:[^\]]*--font-mono[^\]]*\])!?$/u;
/** The elements whose typed text is a field's. */
const FIELDS = new Set(["input", "textarea"]);
/** The display roles a code may be set in, in the mono face. */
const DISPLAY = new Set(["type-title", "type-kpi"]);
export function monoInCodeRole(model, { file }) {
  if (!isFeature(file)) {
    return [];
  }
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    if (FIELDS.has(site.tag?.name)) {
      continue;
    }
    const display = site.entries.some((e) => DISPLAY.has(e.name));
    for (const entry of site.entries) {
      if (!display && MONO_FAMILY.test(splitVariants(entry.name).base)) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" sets the mono face alone, at the size and weight of the sans around it. Set code text in the code role, \`type-code\`, or a \`<code class="type-code">\`; text that is no code stays in the sans. Only a field's typed text (input, textarea) and code shown at a display role's size (\`type-title font-mono\`, \`type-kpi font-mono\`) take the face alone.`,
        });
      }
    }
  }
  return findings;
}
