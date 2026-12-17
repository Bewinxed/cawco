/**
 * What the preview overlay says between a page and the pane that frames it,
 * for a states file whose pane frames a page of the drawing's own origin:
 * the proxy injects the overlay, but under the drawing's own overlay a
 * same-origin frame's stands down (preview overlay.ts), so nothing would
 * answer the pane. Runs in the frame, so its posts come from the frame's
 * window. It says ready as the overlay does: drawn at once, and greeted
 * once the pane's hello came (page-wire.svelte.ts: a ready not greeted is
 * answered with a hello).
 */
const RELAY = `(() => {
  const say = (message) => parent.postMessage(message, location.origin);
  const ready = (greeted) => say({ type: "cawco:ready", url: location.href, title: document.title, greeted });
  const sheets = () => {
    for (const sheet of Object.values(window.__cawcoSheetsOnPage ?? {})) {
      say({ type: "cawco:sheet", sheet });
    }
  };
  addEventListener("cawco:sheet", (event) => say({ type: "cawco:sheet", sheet: event.detail }));
  for (const type of ["cawco:stage-reached", "cawco:stage-laid", "cawco:stage-scrolled", "cawco:stage-fault", "cawco:stage-differences", "cawco:stage-time", "cawco:stage-dials-written"]) {
    addEventListener(type, (event) => say({ type, ...event.detail }));
  }
  addEventListener("message", (event) => {
    if (event.source !== parent || !event.data?.type) return;
    const { type, ...detail } = event.data;
    if (type === "cawco:hello") { ready(true); sheets(); }
    else if (type === "cawco:canvas-view") dispatchEvent(new CustomEvent(type, { detail: detail.view }));
    else if (type.startsWith("cawco:stage-")) dispatchEvent(new CustomEvent(type, { detail }));
  });
  ready(false);
  sheets();
})();`;

/** Puts the relay in each frame of `node`'s page each time it loads: the whole page, since a phone's pane is a sheet in the page's body (a load doesn't bubble, so this listens in capture). */
export const relayInFrames = (node: HTMLElement) => {
  const loaded = (event: Event) => {
    if (event.target instanceof HTMLIFrameElement) {
      const inner = event.target.contentDocument;
      const script = inner?.createElement("script");
      if (inner && script) {
        script.textContent = RELAY;
        inner.head.append(script);
      }
    }
  };
  const page = node.ownerDocument;
  page.addEventListener("load", loaded, true);
  return () => page.removeEventListener("load", loaded, true);
};
