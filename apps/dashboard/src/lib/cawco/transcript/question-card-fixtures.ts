/**
 * Questions a session's agent asks in its composer with something to read
 * first, as core `UserQuestion`s: what QuestionCard.stories.ts draws the
 * card's two columns by, from a two-line context to a twenty-step list.
 */
import type { UserQuestion } from "@cawco/core/session-messages";

const STEPS = [
  "Stop new checkouts on the old `/pay` route.",
  "Copy the 1,284 saved cards to the new vault.",
  "Check each copied card's last four digits.",
  "Point the checkout page at the new payment form.",
  "Turn on Apple Pay for the four shops that asked.",
  "Send one test order per shop, refunded at once.",
  "Read the refunds back from the bank's report.",
  "Move the delivery fee onto the order's own line.",
  "Rewrite the receipt so the fee shows on its own.",
  "Keep the old receipts readable from order history.",
  "Add cash on delivery behind its own switch.",
  "Ask the drivers' app for the cash-taken field.",
  "Hold an unpaid basket until the shop closes.",
  "Email the basket's owner an hour before it goes.",
  "Release the stock of a basket that lapsed.",
  "Show the shop owner the day's unpaid baskets.",
  "Turn the old `/pay` route off.",
  "Delete the old vault's copy after 30 days.",
  "Watch failed payments for a week.",
  "Write the change up for the shop owners.",
];

/** Twenty steps of a plan to read, then three questions on it. */
export const CHECKOUT_PLAN: UserQuestion[] = [
  {
    context: `The checkout rewrite for the corner shops runs in 20 steps. Steps 1 to 10 are ready; the three answers below decide the rest.\n\n${STEPS.map((step, at) => `${at + 1}. ${step}`).join("\n")}`,
    question: "Which payment should the checkout open with?",
    header: "Payment",
    multiSelect: false,
    options: [
      {
        label: "Card first",
        recommended: true,
        description:
          "The card form stands open and Apple Pay is a button above it. People who pay by card finish on one screen, and a saved card is offered on their return.",
      },
      {
        label: "Apple Pay first",
        description:
          "The wallet sheet opens on the first tap and the card form stands behind a link. Fastest on a phone, slower on a desk, where most people have no wallet.",
      },
      {
        label: "Cash on delivery first",
        description:
          "No payment is asked for at checkout. The driver takes it at the door, which costs a second visit whenever nobody is home.",
      },
      {
        label: "Ask every time",
        description:
          "A short list of the three, the one used last on top, so nobody is surprised by what opens.",
      },
      {
        label: "Invoice by email",
        description:
          "The order goes out and a bill follows, for the offices that order every week and settle once a month.",
      },
    ],
  },
  {
    context:
      "Step 13 holds an unpaid basket. A basket holds its stock while it waits, so a long hold keeps items off the shelf.",
    question: "How long should an unpaid basket be kept?",
    header: "Basket",
    multiSelect: false,
    options: [
      {
        label: "Until the shop closes",
        description: "Stock goes back to the shelf every night.",
      },
      {
        label: "One week",
        description: "People come back on the weekend to finish.",
      },
    ],
  },
  {
    context:
      "Step 9 rewrites the receipt. Offices often order for a whole floor, and the person who pays isn't the one who eats.",
    question: "Who gets the receipt?",
    header: "Receipt",
    multiSelect: true,
    options: [
      { label: "The payer", description: "One email, to the card's owner." },
      {
        label: "Everyone on the order",
        description: "Each person named on the order gets a copy.",
      },
      {
        label: "The shop",
        description: "A copy for the shop's own books.",
      },
    ],
  },
];

/** One question with two lines to read first. */
export const REFUND_WINDOW: UserQuestion[] = [
  {
    context:
      "Three refunds this month came after the shop had already paid its supplier. The bank takes 5 working days to return a card payment.",
    question: "How long after an order can a customer still ask for a refund?",
    header: "Refunds",
    multiSelect: false,
    options: [
      {
        label: "7 days",
        recommended: true,
        description: "Covers the bank's 5 days and a weekend.",
      },
      {
        label: "14 days",
        description: "What the four shops offer at the counter today.",
      },
      {
        label: "Until the order is delivered",
        description: "No refunds once the driver has handed it over.",
      },
    ],
  },
];

/** One question with nothing to read first. */
export const ROUTE_NAME: UserQuestion[] = [
  {
    question: "Name the new checkout route `/checkout` or keep `/pay`?",
    header: "Route",
    multiSelect: false,
    options: [
      {
        label: "/checkout",
        description: "Old links are sent on to it for 30 days.",
      },
      { label: "Keep /pay", description: "No links change." },
    ],
  },
];

/** A question whose context is a table of four columns: what Find found for last week's top searches in each of its three ways. */
export const SEARCH_MODES: UserQuestion[] = [
  {
    context: `Find can match three ways. Here is what each found for the five searches people ran most last week, across 2,140 sessions:

| Search | All | Keyword | Meaning only |
| --- | --- | --- | --- |
| \`refund window\` | 41 sessions, the 3 that say it first | 3 sessions, exact words | 38, the exact 3 buried at 12th |
| tray chip overflow | 17, the fix first | 9, two of them old logs | 14, misses the commit title |
| why did the deploy fail | 26, last night's first | 0 | 26, same order as All |
| \`PinCard.svelte\` | 12, the file's edits first | 12, by date | 4, file names don't match by meaning |
| the phone pairing thing | 8, pairing work first | 1, a log line | 8, same as All |

Keyword alone misses anything said in other words. Meaning only loses exact names: file names, commands, quoted phrases.`,
    question: "Which way should Find search when I type?",
    header: "Find",
    multiSelect: false,
    options: [
      {
        label: "All (Recommended)",
        description:
          "Exact words first, then what means the same. Finds a file by its name and a question by its meaning.",
      },
      {
        label: "Keyword",
        description:
          "Only the words as typed. Fast and predictable, and blind to anything said another way.",
      },
      {
        label: "Meaning only",
        description:
          "What the words mean, whatever they say. Good for questions, poor for names and commands.",
      },
      {
        label: "Ask each time",
        description: "A switch beside the field, kept on the last one used.",
      },
    ],
  },
];
