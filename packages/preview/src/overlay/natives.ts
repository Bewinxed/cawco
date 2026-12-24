/**
 * The browser's own functions, as the overlay's witness calls them
 * (witness.ts): taken before any script of the page's, and called so that
 * none a page patches later runs. An array or a list is read by its place:
 * an iterator the page installs never runs.
 */
const { apply } = Reflect;
export const getterOf = (proto: object, name: string) =>
  Object.getOwnPropertyDescriptor(proto, name)?.get as
    ((...args: unknown[]) => unknown) | undefined;
export const call = <T>(fn: unknown, self: unknown, ...args: unknown[]): T =>
  apply(fn as (...args: unknown[]) => unknown, self, args) as T;

const idOf = getterOf(Element.prototype, "id");
const parentOf = getterOf(Node.prototype, "parentElement");
const { closest, getAttribute, matches, querySelectorAll } = Element.prototype;
const { querySelectorAll: inDocument } = Document.prototype;
const { querySelectorAll: inRoot } = DocumentFragment.prototype;
const { getRootNode } = Node.prototype;
const lengthOf = getterOf(NodeList.prototype, "length");
const { item } = NodeList.prototype;

/** `value` as an element the browser made, or null: a native getter throws on anything else. */
export const asElement = (value: unknown): Element | null => {
  try {
    call(idOf, value);
    return value as Element;
  } catch {
    return null;
  }
};
export const attr = (el: Element, name: string): string | null =>
  call<string | null>(getAttribute, el, name);
export const near = (el: Element, selector: string): Element | null =>
  call<Element | null>(closest, el, selector);
export const is = (el: Element, selector: string): boolean =>
  call<boolean>(matches, el, selector);
export const above = (el: Element): Element | null =>
  asElement(call(parentOf, el));

/** The one element under `el` that `selector` names; "several" for more, null for none. */
export const oneUnder = (
  el: Element,
  selector: string
): Element | "several" | null => {
  const found = call<NodeList>(querySelectorAll, el, selector);
  return call<number>(lengthOf, found) > 1
    ? "several"
    : asElement(call(item, found, 0));
};

const each = (found: NodeList, see: (one: Element) => void): void => {
  for (let i = 0; i < call<number>(lengthOf, found); i += 1) {
    see(call<Element>(item, found, i));
  }
};
/** Each element under `el` that `selector` names, told to `see`. */
export const eachUnder = (
  el: Element,
  selector: string,
  see: (one: Element) => void
): void => each(call<NodeList>(querySelectorAll, el, selector), see);

/** Each element of `el`'s own tree that `selector` names, told to `see`. */
export const eachBeside = (
  el: Element,
  selector: string,
  see: (one: Element) => void
): void => {
  const root = call<Node>(getRootNode, el);
  each(
    call<NodeList>(root === document ? inDocument : inRoot, root, selector),
    see
  );
};
