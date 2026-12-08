/**
 * A frame is drawn as its own width says. The canvas draws every story in
 * one page, so the window's width says nothing of a frame's: a story named
 * for a phone, in an embed wider than 640px, would draw its desk layout.
 * Each width condition in the project's sheets is answered by the frame's
 * body instead: its `@media` rules become `@container cawco-width` rules
 * (each frame with a width is that container; the canvas itself is the one
 * a frame without a width answers to), and script that asks `matchMedia`
 * is answered at the frame's width (runtime.ts). A list is answered query
 * by query, so a width in one of its queries is the frame's whatever the
 * others ask. The frame answers the device too: under the tablet's width a
 * phone's coarse pointer, no hover, upright; from there a desk's
 * ({@link DEVICE}), so a frame at 390 draws a phone's touch branches in a
 * desk's browser with a mouse.
 *
 * A frame with a width is a whole screen, as Storybook's `viewport`
 * parameter makes its iframe a device's: the viewport units in the
 * project's sheets (`100dvh`, `50vw`) are answered by the frame's screen,
 * its width and that screen's height (core `screenHeight`: 390×844,
 * 768×1024, a desk's 16:10), which its body carries as {@link SCREEN_VW}
 * and {@link SCREEN_VH}. Read off the window, an `h-dvh` app stood as tall
 * as the render's window in every frame, a phone's included, and grew with
 * it as the picture's pose grew the window for its room, so it never had
 * the room (frame-picture.ts `poseState`). That is a width picked: the
 * design graph's Adapt (core page-wire.ts `ViewScreen`, `window`) draws at
 * the panel's width, and its screen is the panel's too, the room the
 * page's own window gives the drawing ({@link windowDown}): made up from
 * its width, an `h-dvh` board in a 529px panel stood 900px tall at 1440
 * and 1600 at 1200, its foot out of reach. Outside a frame with a width
 * each unit is the window's, as written.
 */

import {
  FRAME_ROOT,
  ROOT_SELECTOR,
  rulesOf,
  screenLength,
  splitWidth,
  VIEWPORT_LENGTH,
} from "@cawco/core/frame-widths";

/**
 * A rule as a frame's container holds it: `:root` and `html` among its
 * selectors stand for the frame's own top ({@link FRAME_ROOT}), so the
 * tokens a phone sets on the root (`@media (pointer: coarse) { :root {
 * --spacing-row: 44px } }`) reach the story inside a phone's frame.
 */
function framedRule(rule: CSSRule): string {
  if (!(rule instanceof CSSStyleRule)) {
    return rule.cssText;
  }
  const selectors = rule.selectorText.split(",").map((one) => one.trim());
  if (!selectors.some((one) => ROOT_SELECTOR.test(one))) {
    return rule.cssText;
  }
  const framed = selectors
    .map((one) => (ROOT_SELECTOR.test(one) ? FRAME_ROOT : one))
    .join(", ");
  return rule.cssText.replace(rule.selectorText, () => framed);
}

const CONVERTED = new WeakSet<CSSRule>();

/** What the page keeps below a drawing at its own window, px (the stage's gutter at its foot, page-style.ts; its top is the screen's, the head floating over it): none on a page that keeps none. */
export const WINDOW_INSET = "--cawco-window-inset";
/** One hundredth of the room the page's own window gives a drawing down, for {@link SCREEN_VH}: its height less {@link WINDOW_INSET}. */
export const windowDown = (): string =>
  `calc((100dvh - var(${WINDOW_INSET}, 0px)) / 100)`;
/**
 * One hundredth of the page's own window across, inside its scroller's
 * gutters, for {@link SCREEN_VW} on a body drawn at that window (the design
 * graph's Adapt, runtime.ts `sizeBody`): `1cqi` of the stage page's body,
 * its query container (page-style.ts). A registered length (page-style.ts
 * `@property`), so it computes to px on the body it is set on: `1cqi`
 * carried in {@link SCREEN_VW} itself answered each container a story lays
 * out inside its body.
 */
export const WINDOW_VW = "--cawco-window-vw";

/** A rule's declarations that measure by the viewport, measured by the frame's screen instead. */
function screenUnits(style: CSSStyleDeclaration): void {
  const found: [string, string, string][] = [];
  for (let at = 0; at < style.length; at += 1) {
    const name = style.item(at);
    const value = style.getPropertyValue(name);
    VIEWPORT_LENGTH.lastIndex = 0;
    if (VIEWPORT_LENGTH.test(value)) {
      found.push([name, value, style.getPropertyPriority(name)]);
    }
  }
  for (const [name, value, priority] of found) {
    style.setProperty(
      name,
      value.replace(VIEWPORT_LENGTH, screenLength),
      priority
    );
  }
}

/** One `@media` rule, at `index` of `container`, put as the frame answers it ({@link rulesOf}); named in `kept` where the window must. The rules after the first that stand in its place are read on by {@link frameWidths}'s walk, finding nothing more to put. */
function asFrame(
  container: CSSStyleSheet | CSSGroupingRule | CSSStyleRule,
  index: number,
  rule: CSSMediaRule,
  kept: Set<string>
): void {
  const split = splitWidth(rule.media.mediaText);
  if (split.kind === "kept") {
    kept.add(`@media ${rule.media.mediaText}`);
  }
  if (split.kind !== "frame") {
    return;
  }
  const inner = [...rule.cssRules].map((one) => one.cssText).join("\n");
  const framed = [...rule.cssRules].map(framedRule).join("\n");
  const rules = rulesOf(split.parts, inner, framed);
  let put = 0;
  try {
    for (const text of rules) {
      container.insertRule(text, index + 1 + put);
      put += 1;
    }
    container.deleteRule(index);
  } catch {
    // One the engine refused: the rules put so far go, and the window keeps the rule as written.
    for (; put > 0; put -= 1) {
      container.deleteRule(index + put);
    }
    kept.add(`@media ${rule.media.mediaText}`);
  }
}

/**
 * Each width `@media` rule under `container` as the frame answers it: an
 * `@container cawco-width` rule with its rules, inside an `@media` of what
 * the window still answers; and each viewport length as the frame's screen
 * answers it ({@link screenUnits}). A rule kept for the window is named in
 * `kept`.
 */
export function frameWidths(
  container: CSSStyleSheet | CSSGroupingRule | CSSKeyframesRule | CSSStyleRule,
  kept: Set<string>
): void {
  let rules: CSSRuleList;
  try {
    rules = container.cssRules;
  } catch {
    return;
  }
  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules.item(index);
    if (!rule || CONVERTED.has(rule)) {
      continue;
    }
    // Keyframes hold no `@media` rule: only their frames' declarations are read.
    if (
      rule instanceof CSSMediaRule &&
      !(container instanceof CSSKeyframesRule)
    ) {
      asFrame(container, index, rule, kept);
    }
    const now = container.cssRules.item(index);
    if (!now) {
      continue;
    }
    CONVERTED.add(now);
    if ("style" in now && now.style instanceof CSSStyleDeclaration) {
      screenUnits(now.style);
    }
    // A keyframes rule too: its frames' declarations hold screen units.
    if (now instanceof CSSGroupingRule || now instanceof CSSKeyframesRule) {
      frameWidths(now, kept);
    }
  }
}
