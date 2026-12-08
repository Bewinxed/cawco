// node measure/controls.mjs <base> [chromium|webkit]
// The Sidebar's controls, pressed in its own page and as an option on the one page: what each press changed
// (its `aria-expanded`, the rows standing under a folded header, a menu opened and where it stands).
import { chromium, webkit } from "playwright-core";

const [base, kind = "chromium"] = process.argv.slice(2);
const browser = await (kind === "webkit" ? webkit : chromium).launch({
  headless: true,
});

/** What a press is judged by, read in the page: the control's state, the rows drawn, any open menu and its box. */
const read = ({ selector }) => {
  const root = document.querySelector(selector);
  const menu = document.querySelector('[role="menu"]');
  const box = menu?.getBoundingClientRect();
  const option = root.closest("[data-cawco-live]") ?? root;
  const area = option.getBoundingClientRect();
  return {
    rows: root.querySelectorAll('[data-slot="context-menu-trigger"]').length,
    expanded: [
      ...root.querySelectorAll(
        '[data-slot="sidebar-menu-button"][aria-expanded]'
      ),
    ]
      .map(
        (el) =>
          `${el.textContent.trim().slice(-9)}=${el.getAttribute("aria-expanded")}`
      )
      .join(" "),
    railAway: root.querySelector('[data-slot="rail"]') === null,
    menu: menu
      ? `${menu.textContent.trim().slice(0, 40)} | inside its option: ${option.contains(menu)} | at ${Math.round(box.x - area.x)},${Math.round(box.y - area.y)}`
      : null,
  };
};

const PRESSES = [
  [
    "Today's header",
    'button[data-slot="sidebar-menu-button"]:has-text("Today")',
  ],
  [
    "Today's header again",
    'button[data-slot="sidebar-menu-button"]:has-text("Today")',
  ],
  [
    "Older's header",
    'button[data-slot="sidebar-menu-button"]:has-text("Older")',
  ],
  [
    "a project's sessions (Hide cockpit's sessions)",
    '[aria-label="Hide cockpit\'s sessions"] >> nth=0',
  ],
  ["Group sessions", '[aria-label="Group sessions"]'],
  ["Filter sessions", '[aria-label="Filter sessions"]'],
  ["the account menu (You, Away)", '[aria-label="You, Away"]'],
  ["Hide sidebar", '[aria-label="Hide sidebar"]'],
];

const run = async (url, selector) => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  await page.goto(url);
  await page.waitForFunction(() => (window.__sized?.length ?? 0) > 0);
  await page.waitForTimeout(500);
  const within = page.locator(selector);
  const out = [["at rest", await page.evaluate(read, { selector })]];
  for (const [name, target] of PRESSES) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const control = within.locator(target).first();
    if ((await control.count()) === 0) {
      out.push([name, "no such control now"]);
      continue;
    }
    await control.click();
    await page.waitForTimeout(500);
    out.push([name, await page.evaluate(read, { selector })]);
  }
  await page.close();
  return out;
};

const own = await run(`${base}/own?s=desk`, "#page > :first-child");
const one = await run(
  `${base}/`,
  '[data-cawco-live="sidebar-0:Desk"] > :first-child',
  "one page"
);
for (const [index, [name, state]] of own.entries()) {
  console.log(
    `${name}\n  own: ${JSON.stringify(state)}\n  one: ${JSON.stringify(one[index][1])}`
  );
}
await browser.close();
