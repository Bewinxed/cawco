// house/skip-hides-by-clip: a box that skips its subtree
// (`content-visibility-hidden`) under some state takes no pointer, and hides,
// without an inherited property under that same state.
//
// `pointer-events-none` and `invisible` are inherited: set on a box, every
// element under it takes the new value, so turning one on or off restyles
// the whole subtree, the very subtree the skip was there to leave alone.
// Chromium holds that restyle back while the subtree is skipped and runs it
// whole the moment anything reads a style inside it, or the box is shown:
// a conversation's pane put away (PaneLeaf) restyled every one of its
// elements on each switch, twice (25,435 elements, 227ms at 1x, on a pane
// with a Changes tab of 810 files; the owner's trace of 2026-12-17: 28,075
// elements, 201ms). A skipped box still takes the pointer over what stands
// under it, so it is clipped to nothing instead (`clipped-away`, design.css),
// which hit-testing honours and nothing under it inherits.
import { sitesOf } from "./classes.mjs";
import { splitVariants } from "./tailwind.mjs";

const INHERITED = new Set(["pointer-events-none", "invisible"]);

/** A class's variant chain, as written, and its utility. */
const partsOf = (name) => {
  const { variants, base } = splitVariants(name);
  return { chain: variants.join(":"), base: base.replace(/^!|!$/gu, "") };
};

export function skipHidesByClip(model) {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    const skipped = new Set();
    for (const entry of site.entries) {
      const { chain, base } = partsOf(entry.name);
      if (base === "content-visibility-hidden") {
        skipped.add(chain);
      }
    }
    if (skipped.size === 0) {
      continue;
    }
    for (const entry of site.entries) {
      const { chain, base } = partsOf(entry.name);
      if (INHERITED.has(base) && skipped.has(chain)) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" sets an inherited property on a box that skips its subtree in the same state: turned on or off, it restyles every element under it. Clip the box to nothing instead (\`clipped-away\`), which takes it out of hit-testing and leaves its subtree's style alone (scripts/lint/design/skip-hide.mjs).`,
        });
      }
    }
  }
  return findings;
}
