// house/no-starting-track: a grid track (`grid-template-rows`,
// `grid-template-columns`) never sets out from `@starting-style`
// (Tailwind's `starting:`). Firefox (162) lays the track out and draws it
// at its end for the first frame, then goes back and opens it: the row
// flashes whole, and everything under it jumps down and up. Opacity,
// height and translate set out from there right in every engine. What opens
// from nothing as it mounts is the kit's `Unfold` (ui/collapsible), which
// takes its first style shut (`data-shut`, collapsible/opens.ts).
//
// This half reads class strings; a stylesheet's own `@starting-style` is
// scripts/lint/no-starting-track.grit's.
import { sitesOf } from "./classes.mjs";
import { splitVariants } from "./tailwind.mjs";

const TRACK = /^!?(?:grid-(?:rows|cols)-|\[grid-template(?:-rows|-columns)?:)/u;

export function startingTracks(model) {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      const { variants, base } = splitVariants(entry.name);
      if (variants.includes("starting") && TRACK.test(base)) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" opens a grid track from \`@starting-style\`: Firefox (162) draws it fully open for the first frame, then opens it. Use the kit's Unfold (ui/collapsible), whose first style is shut (scripts/lint/design/starting-track.mjs).`,
        });
      }
    }
  }
  return findings;
}
