// First, before any module that could make a ResizeObserver: reading
// frame-observer makes the window's own the shared observer's
// (`ForeignResizeObserver`), and an observer made earlier would escape it.
import "#lib/platform/frame-observer.js";
import type { ClientInit, HandleClientError } from "@sveltejs/kit/hooks";
import { claimRegionDrop } from "#lib/cawco/region-held.js";
import { reportError, reportErrorsTo } from "#lib/platform/error-report.js";
import { failureWords, misread } from "#lib/platform/hub-read.js";
import { isLeaving, listenForLeaving } from "#lib/platform/leaving.js";
import { RETIRED_PREFS } from "#lib/platform/prefs.js";
import { pressTiming } from "#lib/platform/press-timing.js";
import { storedKeys, unstore } from "#lib/platform/storage.js";
import { version } from "$app/env";

/** A split's width or expansion as it was kept before kept-split.svelte.ts: `cawco.preview.width.<id>`, `cawco.split-frame.expanded`. */
const SPLIT_KEY_RETIRED = /^cawco\.[\w-]+\.(?:width|expanded)(?:\.|$)/u;

export const init: ClientInit = () => {
  listenForLeaving();
  // The page's copies of prefs no longer kept (prefs.ts `RETIRED_PREFS`).
  for (const pref of RETIRED_PREFS) {
    unstore("local", pref);
  }
  // The window size and insets a home-screen launch on iOS kept for the
  // next launch to stand on: a launch now stands on the window it is given.
  unstore("local", "cawco-launch-window");
  // Each split's width and expansion under keys of their own, kept now in
  // one document the server draws the first paint from (kept-split.svelte.ts).
  for (const key of storedKeys("local")) {
    if (SPLIT_KEY_RETIRED.test(key)) {
      unstore("local", key);
    }
  }
  reportErrorsTo("dashboard", version);
  pressTiming.listen();
};

/**
 * Every error SvelteKit catches: a load's, and (SvelteKit 3) every one a
 * `<svelte:boundary>` holds (RegionBoundary), which it hands here before the
 * boundary sees it (kit client.js, `transformError`). Logged whole, as
 * SvelteKit does not in a build, and sent to the hub. A boundary's is
 * answered `region`, so `page.error` never reads as the route failing
 * (region-held.ts), and carries the throw's own words, which the part's
 * face shows under Show details (fault/rebuild `detailsOf`), or, for an
 * answer another version's hub gave, that this page can't read it. A read the
 * page's teardown cut while it is leaving is no fault of the page's: no
 * console line for it, and the report waits on the page's return
 * (error-report.ts).
 */
export const handleError: HandleClientError = ({ error, event }) => {
  if (!isLeaving()) {
    console.error("[cawco]", error);
  }
  reportError(error, { path: event.url.pathname });
  return claimRegionDrop()
    ? {
        region: true,
        message: misread(error) ? failureWords(error) : String(error),
      }
    : undefined;
};
