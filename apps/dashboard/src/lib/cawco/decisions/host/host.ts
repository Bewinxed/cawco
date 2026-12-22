/**
 * A decision page's host entry (hub decision-host.ts bundles it; hub
 * decision-program.ts serves the page around it): the program drawn by
 * Host.svelte in a shadow root of the page's (house-root.svelte.ts), whose document
 * is the project's: its stylesheet, and the components the cards' options
 * show, each slotted into its card (StoryInPage.svelte). The page follows the
 * host's scheme (the overlay sets `color-scheme` and `data-theme` from it).
 * Its errors go to the hub's error log through its preview origin (core
 * `PREVIEW_ERRORS_PATH`), as the dashboard's do through its own.
 */

import { CARDS_HOST } from "@cawco/core/house-root";
import { reportErrorsTo } from "#lib/platform/error-report.js";
import { relayAway } from "./away";
import Host from "./Host.svelte";
import { drawInHouse } from "./house-root.svelte.js";
import { bridge, picks, refusal, sent, takeServed } from "./page.svelte.js";
import { startReferenceFaces } from "./references.svelte.js";
import { darkOn } from "./scheme.svelte.js";

/** The commit the host was built from (hub decision-host.ts `define`): its reports name it. */
declare const CAWCO_HOST_BUILD: string;

reportErrorsTo("preview", CAWCO_HOST_BUILD);
// The faces of the page's references, heard from now on.
startReferenceFaces();
takeServed(document);
bridge()?.on("picks", (next) => {
  picks.now = next;
});
bridge()?.on("sent", (at, waits) => {
  sent.at = at;
  sent.waits = waits;
});
bridge()?.on("refused", (reason) => {
  refusal.reason = reason;
});
darkOn(document.documentElement);
const host = document.getElementById(CARDS_HOST);
if (host) {
  // A layer the project's code opens on the page's body stands over the cards, and takes no press meant for them while it holds the body's.
  const cards = await drawInHouse(
    host,
    "display: block; position: fixed; inset: 0; isolation: isolate; pointer-events: auto",
    Host
  );
  relayAway(cards);
}
