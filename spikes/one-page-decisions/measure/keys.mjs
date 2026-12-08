// node measure/keys.mjs <url> : keys typed in a card's own field, and in a live option, and who hears them:
// the live options' DOM changes while the person types in the card's note, and the page's Send while they press
// Command-Enter inside a live option.
import { chromium } from "playwright-core";

const [url] = process.argv.slice(2);
const SEND = /send/iu;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const posts = [];
page.on("request", (r) => {
  if (r.method() === "POST") {
    posts.push(r.url());
  }
});
page.on("console", (m) => {
  if (SEND.test(m.text())) {
    posts.push(`console: ${m.text().slice(0, 120)}`);
  }
});
await page.goto(url);
await page.waitForFunction(() => (window.__sized?.length ?? 0) > 0);
await page.evaluate(() => {
  window.__moved = {};
  for (const live of document.querySelectorAll("[data-cawco-live]")) {
    new MutationObserver((records) => {
      const k = live.dataset.cawcoLive;
      window.__moved[k] ??= [];
      for (const r of records) {
        if (window.__moved[k].length < 6) {
          window.__moved[k].push(
            `${r.type} ${r.attributeName ?? ""} on ${r.target.nodeName?.toLowerCase()}${r.target.dataset?.slot ? `[${r.target.dataset.slot}]` : ""}`
          );
        }
      }
    }).observe(live, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  }
  window.__sent = [];
  window.__frozen = Object.isFrozen(window.cawco);
});
// The card's note: its "Add a note" control opens the field.
const card = page.locator("cawco-decisions");
await card.getByText("Add a note").first().click();
await page.waitForTimeout(300);
const field = card.locator("textarea, input[type=text]").first();
await field.click();
const typing = {};
for (const key of [
  "a",
  "/",
  "[",
  "Escape",
  "Control+b",
  "Control+k",
  "Control+Enter",
]) {
  await page.evaluate(() => {
    window.__moved = {};
  });
  await page.keyboard.press(key);
  await page.waitForTimeout(300);
  typing[key] = await page.evaluate(() => ({
    moved: { ...window.__moved },
    sent: window.__sent.length,
  }));
}
// Control-Enter with focus on a control in a live option (the phone sheet's first button).
await page.evaluate(() => {
  document
    .querySelector('[data-cawco-live="sidebar-1:PhoneSheet"] button')
    .focus();
});
await page.keyboard.press("Control+Enter");
await page.waitForTimeout(500);
const inLive = await page.evaluate(() => ({
  sent: window.__sent.length,
  sentWith: window.__sent.at(-1) ?? null,
}));
console.log(
  JSON.stringify(
    {
      frozen: await page.evaluate(() => window.__frozen),
      posts,
      typingInCardNote: typing,
      controlEnterInLiveSearch: inLive,
    },
    null,
    1
  )
);
await browser.close();
