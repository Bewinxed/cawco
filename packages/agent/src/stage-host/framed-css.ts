/**
 * A build's stylesheets written as a frame answers them (canvas width.ts),
 * once as the build ends (host.ts `builtPlugin`): each width `@media` rule
 * as the frame's `@container cawco-width`, `:root` inside it as the
 * frame's top, and each viewport length as the frame's screen. The canvas
 * page does the same to every sheet it loads, through the CSSOM
 * (`frameWidths`), which makes each frame its own copy of the sheet; a
 * built page skips the sheets written here (runtime.ts `framed`), so every
 * frame of a page shares one parse of them: measured on ten frames of
 * the dashboard's reference chip story (2026-12-08), 2.3 MB a frame and a
 * quarter of its boot in Chromium, 3.5 MB and a quarter in a phone's
 * WebKit.
 */

import {
  FRAME_ROOT,
  ROOT_SELECTOR,
  rulesOf,
  screenLength,
  splitWidth,
  VIEWPORT_LENGTH,
} from "@cawco/core/frame-widths";
import postcss, { type ChildNode, type Container, type Rule } from "postcss";

/** A rule as a frame's container holds it: `:root` and `html` among its selectors stand for the frame's own top (width.ts `framedRule`). */
function framedText(node: ChildNode): string {
  const copy = node.clone();
  const own = (rule: Rule) => {
    if (rule.selectors.some((one) => ROOT_SELECTOR.test(one.trim()))) {
      rule.selectors = rule.selectors.map((one) =>
        ROOT_SELECTOR.test(one.trim()) ? FRAME_ROOT : one
      );
    }
  };
  if (copy.type === "rule") {
    own(copy);
  } else if (copy.type === "atrule") {
    copy.walkRules(own);
  }
  return copy.toString();
}

/** A `@keyframes` rule's name, whose frames hold no `@media`: it is passed by whole. */
const KEYFRAMES = /keyframes$/iu;

/** Each width `@media` rule under `container`, innermost first, put as the frame answers it (width.ts `asFrame`); one whose width can't be parted from the rest stays for the window. */
function framedMedia(container: Container): void {
  for (const node of [...(container.nodes ?? [])]) {
    if (node.type === "atrule" && KEYFRAMES.test(node.name)) {
      continue;
    }
    if ("nodes" in node && node.nodes) {
      framedMedia(node);
    }
    if (node.type !== "atrule" || node.name.toLowerCase() !== "media") {
      continue;
    }
    const split = splitWidth(node.params);
    if (split.kind !== "frame") {
      continue;
    }
    const children = node.nodes ?? [];
    const inner = children.map((one) => one.toString()).join("\n");
    const framed = children.map(framedText).join("\n");
    node.replaceWith(
      postcss.parse(rulesOf(split.parts, inner, framed).join("\n")).nodes
    );
  }
}

/** Stylesheet `css` as every frame answers it ({@link framedMedia}, and its viewport lengths as the frame's screen). */
export function framedCss(css: string): string {
  const root = postcss.parse(css);
  root.walkDecls((decl) => {
    VIEWPORT_LENGTH.lastIndex = 0;
    if (VIEWPORT_LENGTH.test(decl.value)) {
      decl.value = decl.value.replace(VIEWPORT_LENGTH, screenLength);
    }
  });
  framedMedia(root);
  return root.toString();
}
