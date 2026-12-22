/**
 * What house/no-platform-patch must refuse (expected.txt), and what it lets
 * stand: a write to a prototype, a platform object's method replaced, and a
 * property defined on a platform object.
 */
const answer = async () => await Promise.resolve(null);
const drop = () => undefined;
const PLANTED = "planted";

export class Gauge {
  level = 0;
  /** A method in the class's body, and one an instance of ours replaces: no finding. */
  read(): number {
    return this.level;
  }
  still(): void {
    this.read = () => 0;
  }
}

export function prototypes(): void {
  Storage.prototype.getItem = () => null;
  Element.prototype.checkVisibility ??= () => true;
  Gauge.prototype.read = () => 1;
  (Element.prototype as unknown as Record<string, unknown>)[PLANTED] = drop;
  Object.assign(Element.prototype, { planted: drop });
  Object.defineProperty(Element.prototype, "planted", { value: drop });
}

export function instances<T extends HTMLElement>(
  response: Response,
  el: HTMLElement | null,
  own: T,
  storage: Storage
): void {
  response.json = answer;
  if (el) {
    el.focus = drop;
  }
  own.focus = drop;
  storage.getItem = () => null;
  window.ResizeObserver = class extends ResizeObserver {};
  globalThis.fetch = Object.assign(() => Promise.reject(new Error("no")), {
    preconnect: drop,
  });
  (window as unknown as { fetch: unknown }).fetch = drop;
  for (const method of ["pushState", "replaceState"] as const) {
    history[method] = drop;
  }
}

const { defineProperty } = Object;
const SCALE = "devicePixelRatio";

export function defined(
  el: HTMLElement,
  run: Animation,
  view: Window,
  unread: string
): void {
  Object.defineProperty(el, "planted", { value: 1 });
  Object.defineProperties(run, { playState: { get: () => "finished" } });
  Reflect.defineProperty(navigator, "onLine", { get: () => true });
  defineProperty(document, "hidden", { get: () => false });
  // On the page's global: a name the platform declares, and one no type says.
  Object.defineProperty(window, "matchMedia", { value: drop });
  Object.defineProperty(view, SCALE, { value: 1 });
  Object.defineProperties(globalThis, { fetch: { value: drop } });
  Object.defineProperty(window, unread, { value: 1 });
}

declare global {
  interface Window {
    plantedMark?: { ready: boolean };
  }
}
const MARK = "__plantedMark";

// Left: an event handler's slot, a property the platform lets a page write,
// a name of ours published on the page's global, and a member of an object
// of ours, whatever it is called.
export function left(
  el: HTMLElement,
  ours: { fetch: typeof fetch; focus: () => void },
  gauge: Gauge
): Record<string, unknown> {
  el.onclick = drop;
  el.id = "planted";
  document.title = "planted";
  Object.defineProperty(window, "plantedMark", { value: { ready: true } });
  Object.defineProperty(window, MARK, { value: 1 });
  Object.defineProperties(globalThis, { planted: { value: 1 } });
  ours.fetch = fetch;
  ours.focus = drop;
  gauge.read = () => 2;
  const plain: Record<string, unknown> = {};
  plain.focus = drop;
  Object.defineProperty(plain, "__proto__", { value: 1 });
  Object.defineProperty(gauge, "level", { value: 1 });
  Object.defineProperty({ level: 1 }, "level", { value: 2 });
  Object.assign(el.style, { color: "red" });
  Object.assign(plain, { focus: drop });
  Element.prototype.getAnimations.call(el);
  return plain;
}
