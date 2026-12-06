// Caw's faces as the server serves them: each still a page draws in its first paint (the bar's
// face, `NeedsCaw`), pictured as the dashboard's `cawStill` pictures it (its box with 2 CSS px
// of canvas past it, the 592 artboard placed by the 512 box, the scheme's rim settled, `pixel`
// set for the device pixels it is drawn on), on Rive's official runtime in headless Chromium,
// light and dark, at 1x, 2x and 3x. The dashboard draws the picture under the face's canvas
// (CawFace), so he stands in the server's page, and the canvas's own copy lands on it.
//
// Run after a change to a face's .riv file: node faces.mjs
// It writes apps/dashboard/src/lib/assets/caw-faces/<file>-<px>-<scheme>@<ratio>x.png.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { chromiumPath } from "./chromium-path.mjs";

/** Each face a first paint draws: its file, at each CSS px side it is drawn at. */
export const SERVED_FACES = [{ file: "compacted", sizes: [16, 24] }];
const RATIOS = [1, 2, 3];
const BLEED = 2;

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const runtimeDir = here("./node_modules/@rive-app/canvas-advanced/");
const out = here("../../../apps/dashboard/src/lib/assets/caw-faces/");

const PAGE = `
import RiveFactory from "/canvas_advanced.mjs";
const rive = await RiveFactory({ locateFile: (f) => "/" + f });
const ARTBOARD = 592;
const BOX = { x: 43, y: 40, side: 512 };
window.picture = async (b64, css, ratio, dark, bleed) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const file = await rive.load(bytes);
  const span = css + 2 * bleed;
  const backing = Math.round(span * ratio);
  const scale = backing / span;
  const box = { x: bleed * scale, y: bleed * scale, side: css * scale };
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = backing;
  const renderer = rive.makeRenderer(canvas);
  const artboard = file.artboardByName("Caw");
  const machine = new rive.StateMachineInstance(artboard.stateMachineByName("CawStates"), artboard);
  const caw = file.defaultArtboardViewModel(artboard).defaultInstance();
  machine.bindViewModelInstance(caw);
  caw.boolean("dark").value = dark;
  caw.number("pixel").value = BOX.side / box.side;
  caw.boolean("reducedMotion").value = true;
  for (let s = 0; s < 60; s++) machine.advanceAndApply(1 / 60);
  const unit = box.side / BOX.side;
  const frame = { minX: box.x - BOX.x * unit, minY: box.y - BOX.y * unit, maxX: box.x + (ARTBOARD - BOX.x) * unit, maxY: box.y + (ARTBOARD - BOX.y) * unit };
  renderer.clear();
  renderer.save();
  renderer.align(rive.Fit.contain, rive.Alignment.center, frame, artboard.bounds);
  artboard.draw(renderer);
  renderer.restore();
  renderer.flush();
  rive.resolveAnimationFrame();
  const png = canvas.toDataURL("image/png").split(",")[1];
  renderer.delete(); machine.delete(); artboard.delete(); file.unref?.();
  return png;
};
window.ready = true;
`;

const ORIGIN = "http://caw.local";
const browser = await chromium.launch({
  headless: true,
  executablePath: chromiumPath(),
});
const context = await browser.newContext();
await context.route(`${ORIGIN}/**`, (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/") {
    return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><body><script type="module">${PAGE}</script></body>`,
    });
  }
  if (path === "/canvas_advanced.mjs") {
    return route.fulfill({
      contentType: "text/javascript",
      body: readFileSync(join(runtimeDir, "canvas_advanced.mjs")),
    });
  }
  if (path.endsWith(".wasm")) {
    return route.fulfill({
      contentType: "application/wasm",
      body: readFileSync(join(runtimeDir, "rive.wasm")),
    });
  }
  return route.fulfill({ status: 404, body: "" });
});
const page = await context.newPage();
page.on("pageerror", (e) => console.error(`[page] ${e.message}`));
await page.goto(`${ORIGIN}/`);
await page.waitForFunction("window.ready === true", null, { timeout: 60_000 });

mkdirSync(out, { recursive: true });
for (const { file, sizes } of SERVED_FACES) {
  const b64 = readFileSync(here(`../caw/${file}.riv`)).toString("base64");
  for (const css of sizes) {
    for (const ratio of RATIOS) {
      for (const scheme of ["light", "dark"]) {
        const png = await page.evaluate(
          ([b, c, r, d, bleed]) => window.picture(b, c, r, d, bleed),
          [b64, css, ratio, scheme === "dark", BLEED]
        );
        const name = `${file}-${css}-${scheme}@${ratio}x.png`;
        writeFileSync(join(out, name), Buffer.from(png, "base64"));
        console.log(`faces: wrote ${name}`);
      }
    }
  }
}
await browser.close();
