/**
 * Antigravity's mark as pictures (`bun run antigravity-mark`): its SVG
 * (@cawco/icons/marks SvgAntigravity, Iconify's `logos:antigravity`) drawn by
 * Chromium at the 16 CSS px HarnessLogo shows it at, for 1x, 2x and 3x
 * displays, into src/lib/assets/brand/antigravity@<ratio>x.png. Run it when
 * the icon set's drawing changes. HarnessLogo says why it is a picture.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { chromium } from "playwright-core";

/** The side HarnessLogo draws a mark at, CSS px (`size-icon-16`). */
const SIDE = 16;
const RATIOS = [1, 2, 3];

interface IconSet {
  height: number;
  icons: Record<
    string,
    { body: string; height?: number; width?: number } | undefined
  >;
  width: number;
}
const set: IconSet = JSON.parse(
  readFileSync(
    createRequire(import.meta.url).resolve("@iconify-json/logos/icons.json"),
    "utf8"
  )
);
const icon = set.icons.antigravity;
if (!icon) {
  throw new Error("@iconify-json/logos has no antigravity");
}
const box = `0 0 ${icon.width ?? set.width} ${icon.height ?? set.height}`;

const browser = await chromium.launch();
for (const ratio of RATIOS) {
  const page = await browser.newPage({
    deviceScaleFactor: ratio,
    viewport: { width: SIDE, height: SIDE },
  });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${icon.body}</svg>`
  );
  await page.screenshot({
    omitBackground: true,
    path: join(
      import.meta.dirname,
      `../src/lib/assets/brand/antigravity@${ratio}x.png`
    ),
  });
}
await browser.close();
