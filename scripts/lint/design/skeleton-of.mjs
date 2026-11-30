// house/skeleton-of-only: a loading state draws the bones captured from its
// own piece, through the kit's SkeletonOf (ui/skeleton/skeleton-of.svelte,
// decision d646f8d3 "Captured at build time"); a placeholder placed by hand
// is the old design the owner asked to have removed once the new one stood
// ("if we design something new please remove the old one", pin 15 on the
// design system board). So no component named Skeleton stands in markup
// outside the kit's skeleton folder: the generic block it named is gone, and
// a new one under that name would bring it back.
import path from "node:path";
import { DASHBOARD, eachNode } from "./model.mjs";

/** The kit's skeleton folder, where the bones are drawn. */
const KIT = "src/lib/components/ui/skeleton/";

const NAMED = /(?:^|\.)Skeleton$/u;

const MESSAGE =
  "A loading state draws its piece's captured bones: wrap the piece in SkeletonOf (ui/skeleton/skeleton-of.svelte) with its bones imported from bones/<name>.bones.json, drawn by its fixture on /dev/bones and captured with `bun run bones <name>`. A hand-placed Skeleton is the old design.";

export function skeletonOfOnly(model) {
  if (model.kind !== "svelte") {
    return [];
  }
  if (path.relative(DASHBOARD, model.file).startsWith(KIT)) {
    return [];
  }
  const findings = [];
  eachNode(model, (node) => {
    if (node.type === "Component" && NAMED.test(node.name)) {
      findings.push({ start: node.start, end: node.end, message: MESSAGE });
    }
  });
  return findings;
}
