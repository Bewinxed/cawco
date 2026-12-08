/**
 * The cards' entry: defines `<cawco-decisions>` and hands it the picks the
 * overlay keeps, as the decision host's entry does (decisions/host/host.ts).
 */
import {
  bridge,
  picks,
  refusal,
  sent,
} from "$lib/cawco/decisions/host/page.svelte.js";
import { startReferenceFaces } from "$lib/cawco/decisions/host/references.svelte.js";
import "./Decisions.element.svelte";

startReferenceFaces();
bridge()?.on("picks", (next) => {
  picks.now = next;
});
bridge()?.on("sent", (at) => {
  sent.at = at;
});
bridge()?.on("refused", (reason) => {
  refusal.reason = reason;
});
