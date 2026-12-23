---
version: 1
slug: "src-lib-cawco-decisions-decisionpage-svelte"
primary_target: "src/lib/cawco/decisions/DecisionPage.svelte"
related_targets: []
---

# Decision page

The owner's picks for a decision page's cards (`decisions/DecisionPage.svelte`, the kit's `.dp-card`).

- A press on an option picks it, kept at once, and the card stays open. There is no Continue, no Done and no fold.
- The page's own Send, at its foot, is the only Send: the panel's head and a Needs you row have none for a decision page.
- A note is read for intent: one with no pick is the person talking, answered first and then asked again.
- What the live page can't do is said in the docked composer, over the note: a Send of it that didn't go, or "Can't reach the hub" with Try again once its link stood lost past its grace. The page pads for it, so on a phone, where little of the page shows, it covers no card, and no card moves under the pointer as it comes and goes.
