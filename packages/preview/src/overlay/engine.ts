/**
 * The engine the overlay runs in. Tune's probe sheet takes what each engine
 * adds to a page's style for free (tune-cascade.ts): Chromium judges an
 * added `@container` and `@scope` rule without restyling anything they
 * don't match, Firefox an added `@container`, and WebKit neither, nor does
 * it take a sheet away without restyling the whole document. The vendor
 * WebKit says is Apple's on every platform, and Gecko's user agent names
 * Firefox; anything else is taken for Chromium.
 */
export type Engine = "blink" | "gecko" | "webkit";

function engineOf(): Engine {
  if (navigator.vendor.startsWith("Apple")) {
    return "webkit";
  }
  return navigator.userAgent.includes("Firefox/") ? "gecko" : "blink";
}

export const engine: Engine = engineOf();
