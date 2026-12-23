declare const el: Element;
declare const view: Window & typeof globalThis;
// Planted: events of the page's own window, sent to an element.
el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
el.dispatchEvent(new Event("change"));
// Allowed: the element's own window's, and what the page sends itself.
el.dispatchEvent(new view.PointerEvent("pointerdown", { bubbles: true }));
dispatchEvent(new CustomEvent("cawco:said"));
window.dispatchEvent(new CustomEvent("cawco:said"));
