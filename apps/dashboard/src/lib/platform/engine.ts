/**
 * The browser engine this page runs in, read off the vendor each names on
 * every port: WebKit is Apple's on Safari, iOS, macOS, and WebKitGTK and WPE
 * on Linux (WebCore `NavigatorBase::vendor`), Chromium Google's in every
 * browser built on it, and Gecko names none.
 */

import type { Engine } from "@cawco/core/stage";

/** This page's engine; Chromium's where there is no browser (a page drawn on the server). */
export const engineHere = (): Engine => {
  if (typeof navigator === "undefined") {
    return "chromium";
  }
  if (navigator.vendor === "Apple Computer, Inc.") {
    return "webkit";
  }
  return navigator.vendor ? "chromium" : "gecko";
};
