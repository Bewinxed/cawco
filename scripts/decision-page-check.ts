/**
 * `bun scripts/decision-page-check.ts` (part of `bun run check`): every
 * decision page the hub hosts renders. The decision host is built and
 * served as a source checkout's hub serves it (hub decision-host.ts
 * `decisionHostFile`, its build on a thread of its own), around a program
 * built as an artifact's is (hub decision-program.ts `buildProgram`), and a
 * headless Chromium opens the page: its card's question and each option's
 * label must draw, and the page must throw nothing. Its look card shows
 * each option live in a Preview, so the hub refusing a Preview as an
 * option's picture fails it too. Building the bundle
 * alone passed while the browser threw at its first line: the kit had
 * reached Vite's `import.meta.glob`, which Bun's bundler left as written
 * (cawco#29), and every decision page drew nothing.
 *
 * Its Chromium is the repo's playwright-core's, installed once with
 * `bunx playwright-core install chromium`. Prints what failed; exits 1 on it.
 */
import { chromium } from "playwright-core";
import { KIND_SEED } from "../packages/core/src/decides";
import { decisionHostFile } from "../packages/hub/src/decision-host";
import {
  buildProgram,
  DECISION_ASSETS,
} from "../packages/hub/src/decision-program";

// Read at run time beyond its imports: the host's components and sheet,
// and the house faces' files; check.ts keys the check on them.
export const checkReads = [
  "apps/dashboard/",
  "design/",
  "packages/",
  "assets/",
  "apps/apple/Packages/CawCoKit/Sources/CawCoDesign/Resources/Fonts/",
];

const QUESTION = "What does a customer pay for?";
const OPTIONS = ["Per seat", "Per machine"];
const LOOK = "How large are the status marks in a row?";
const SIZES = ["As tall as the capitals", "Twice that"];
/**
 * Two cards, as the decision-page skill's library (LIBRARY.md) writes them:
 * a scope card, and a look card whose options each show the real element
 * live, a Preview of a design graph's story as its media, which the hub
 * takes as each option's picture.
 */
const PROGRAM = `root = Decisions("Price the hosted plan", [shape, marks])
shape = Decision("shape", "${QUESTION}", [seat, machine], "A machine is what the fleet costs to run.", [], [], false, null, "scope")
seat = Option("seat", "${OPTIONS[0]}", "Each person on the team pays; a solo builder with five machines pays once.", false)
machine = Option("machine", "${OPTIONS[1]}", "Each machine that joins the fleet pays; a team on one machine pays once.", true)
marks = Decision("marks", "${LOOK}", [small, large], "A mark twice the capitals reads at a glance in a dense list.", [], [], false, null, "look")
small = Option("small", "${SIZES[0]}", "Rows stay as quiet as today; a state is read up close.", false, [Preview("status-marks", null, ["InRows12"])])
large = Option("large", "${SIZES[1]}", "A state reads at a glance; each row's marks take more room.", true, [Preview("status-marks", null, ["InRows24"])])
`;
/** How long the page may take to draw its card once loaded, the host built before it asks. */
const DRAWN_WITHIN_MS = 10_000;

const started = performance.now();
const failed: (why: string) => never = (why) => {
  console.error(`decision-page-check: ${why}`);
  process.exit(1);
};

const built = await buildProgram(
  PROGRAM,
  () => Promise.resolve({ problem: "the check's page shows no image" }),
  (asked) => asked,
  KIND_SEED
);
if (!("html" in built)) {
  failed(`the hub refused the check's program: ${JSON.stringify(built)}`);
}
const { html } = built;

// The host's build, before the page asks for it: its time is no page's.
if (!(await decisionHostFile("host.js"))) {
  failed("the decision host built no host.js");
}

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return new Response(html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (pathname.startsWith(DECISION_ASSETS)) {
      return (
        (await decisionHostFile(pathname.slice(DECISION_ASSETS.length))) ??
        new Response(null, { status: 404 })
      );
    }
    // The host's error reports (core PREVIEW_ERRORS_PATH) and anything else.
    return new Response(null, { status: 204 });
  },
});

const browser = await chromium.launch();
const thrown: string[] = [];
/** What the page logged as errors: an error a component's boundary caught is logged, never thrown. */
const logged: string[] = [];
/** The first of the card's words the page did not draw. */
let missing: string | undefined;
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => thrown.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      logged.push(message.text());
    }
  });
  await page.goto(`http://127.0.0.1:${server.port}/`);
  for (const text of [QUESTION, ...OPTIONS, LOOK, ...SIZES]) {
    const drawn = await page
      .getByText(text, { exact: true })
      .first()
      .waitFor({ state: "visible", timeout: DRAWN_WITHIN_MS })
      .then(
        () => true,
        () => false
      );
    if (!drawn) {
      missing = text;
      break;
    }
  }
} finally {
  await browser.close();
  await server.stop(true);
}
const threw = thrown.length > 0 ? `; it threw:\n${thrown.join("\n")}` : "";
if (missing !== undefined) {
  const errors = logged.length > 0 ? `; it logged:\n${logged.join("\n")}` : "";
  failed(
    `the page drew no "${missing}" within ${DRAWN_WITHIN_MS / 1000}s${threw}${errors}`
  );
}
if (threw) {
  failed(`the page drew its cards${threw}`);
}
const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(
  `decision-page-check: a decision page drew its cards and threw nothing (${seconds}s)`
);
