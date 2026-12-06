// The Chromium the mascot's runtime scripts drive (measure-rim, prove-viewmodel, faces): the
// newest Playwright has cached, where Playwright installs its browsers (playwright-core
// registry): PLAYWRIGHT_BROWSERS_PATH, else the XDG cache home ($XDG_CACHE_HOME, or ~/.cache
// when it is unset) and ms-playwright.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const CHROMIUM_DIR = /^chromium-\d+$/u;

export function chromiumPath() {
  const root =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    join(
      process.env.XDG_CACHE_HOME || join(process.env.HOME, ".cache"),
      "ms-playwright"
    );
  const revs = existsSync(root)
    ? readdirSync(root)
        .filter((d) => CHROMIUM_DIR.test(d))
        .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
    : [];
  // Newest revision first; newer revisions ship chrome-linux64, older ones chrome-linux.
  for (const rev of revs) {
    for (const sub of ["chrome-linux64", "chrome-linux"]) {
      const exe = join(root, rev, sub, "chrome");
      if (existsSync(exe)) {
        return exe;
      }
    }
  }
  throw new Error(
    `No cached Chromium under ${root}; run: npx playwright-core install chromium`
  );
}
