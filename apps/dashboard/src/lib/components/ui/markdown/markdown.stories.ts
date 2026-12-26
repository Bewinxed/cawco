/**
 * The kit's Markdown (Component Story Format 3, live components), mounted as
 * itself: an agent's reply with a heading, a list, inline code and a block
 * of code. The meta's args are every story's; a story's own args are what
 * it changes.
 */
import Markdown from "./markdown.svelte";

export default {
  title: "Kit/Markdown",
  component: Markdown,
  args: {
    source: [
      "### The pairing flow is in",
      "",
      "The phone now scans the hub's code and **approves** the session from the lock screen.",
      "",
      "- `PairingScreen` draws the code at 390 and 1440",
      "- the hub keeps one token per phone",
      "- [the brief](https://example.com/brief) is updated",
      "",
      "```ts",
      'await hub.pair({ phone: "iphone-of-sam", ttl: 300 });',
      "```",
    ].join("\n"),
  },
};

/** A finished reply. */
export const Reply = {};

/** A short note of one line. */
export const OneLine = {
  args: {
    source: "Checks passed on `main`; the release is tagged **0.42.0**.",
  },
};

/** Arabic words: each block, and a table's columns, run from the right; an English table keeps its own way. */
export const Arabic = {
  args: {
    source: [
      "### دفتر الفواتير",
      "",
      "فاتورة شركة النور للتجارة رقم INV-2041 مستحقة يوم 14 يناير.",
      "",
      "`billing/invoices.csv` هو الملف الذي فيه كل الفواتير، و`INV-2042` منه.",
      "",
      "- `bun run export` يكتب الملف من جديد.",
      "",
      "| الفاتورة | العميل | المبلغ |",
      "| --- | --- | ---: |",
      "| INV-2041 | شركة النور | 12,480 ر.ق |",
      "| INV-2042 | Maya Haddad | 960 ر.ق |",
      "",
      "| `INV-2043` | مدفوعة |",
      "| --- | --- |",
      "| `INV-2044` | متأخرة |",
      "",
      "| Invoice | Client | Amount |",
      "| --- | --- | ---: |",
      "| INV-2041 | شركة النور | QAR 12,480 |",
    ].join("\n"),
  },
};
