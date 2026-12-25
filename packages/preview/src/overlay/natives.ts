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
const nextOf = getterOf(Element.prototype, "nextElementSibling");
const firstChildOf = getterOf(Element.prototype, "firstElementChild");
const beforeOf = getterOf(Element.prototype, "previousElementSibling");
const { closest, getAttribute, matches, querySelector, querySelectorAll } =
  Element.prototype;
const { create } = Object;
const { querySelectorAll: inDocument } = Document.prototype;
const { querySelectorAll: inRoot } = DocumentFragment.prototype;
const { getRootNode } = Node.prototype;
const lengthOf = getterOf(NodeList.prototype, "length");
const { item } = NodeList.prototype;

/** `value` as an element the browser made, or null: a native getter throws on anything else. */
export const asElement = (value: unknown): Element | null => {
  // Told apart first: a throw costs more than the whole read.
  if (value === null || value === undefined) {
    return null;
  }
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

/** The element right after `el` under the same parent, and the one right before it. */
export const after = (el: Element): Element | null =>
  call<Element | null>(nextOf, el);
export const before = (el: Element): Element | null =>
  call<Element | null>(beforeOf, el);

/** `el`'s first child that is an element. */
export const firstChild = (el: Element): Element | null =>
  call<Element | null>(firstChildOf, el);

/** The first element under `el` that `selector` names, where the browser stops looking. */
export const firstUnder = (el: Element, selector: string): Element | null =>
  call<Element | null>(querySelector, el, selector);

/** `el` itself where `selector` names it, or the first under it that it does. */
export const firstIn = (el: Element, selector: string): Element | null =>
  is(el, selector) ? el : firstUnder(el, selector);

/** Whether `selector` names another element under `el` than `first`, the first it names there. */
const anotherUnder = (
  el: Element,
  first: Element,
  selector: string
): boolean => {
  if (firstUnder(first, selector)) {
    return true;
  }
  for (let at: Element | null = first; at && at !== el; at = above(at)) {
    for (let next = after(at); next; next = after(next)) {
      if (firstIn(next, selector)) {
        return true;
      }
    }
  }
  return false;
};

/** The one element under `el` that `selector` names; "several" for more, null for none. It looks no further than the second. */
export const oneUnder = (
  el: Element,
  selector: string
): Element | "several" | null => {
  const first = firstUnder(el, selector);
  return first && anotherUnder(el, first, selector) ? "several" : first;
};

/** As {@link oneUnder}, where `selector` names nothing under `read`, a child of `el`: what stands there isn't looked through again. */
const onePast = (
  el: Element,
  read: Element,
  selector: string
): Element | "several" | null => {
  let one: Element | null = null;
  for (let child = firstChild(el); child; child = after(child)) {
    const first =
      child !== read || is(read, selector) ? firstIn(child, selector) : null;
    if (first && (one || anotherUnder(child, first, selector))) {
      return "several";
    }
    one ??= first;
  }
  return one;
};

/** What holds the nearest elements `selector` names: `from` or the nearest above it that holds any, before one `until` names, and the one it holds, or "several". Each part of the page is read once, however many hold it. */
export const nearestHolder = (
  from: Element | null,
  selector: string,
  until?: string
): { el: Element; held: Element | "several" } | null => {
  let read: Element | null = null;
  for (let el = from; el && !(until && is(el, until)); el = above(el)) {
    const held: Element | "several" | null = read
      ? onePast(el, read, selector)
      : oneUnder(el, selector);
    if (held) {
      return { el, held };
    }
    read = el;
  }
  return null;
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

/** A record by word that no prototype stands behind: what a page puts on `Object.prototype` is never read, or set, through it. */
export const byWord = <T>(): Record<string, T | undefined> =>
  call(create, Object, null);

/** The words of `list`, an attribute's, as HTML and CSS part them, each told to `see`. */
export const eachWord = (
  list: string | null,
  see: (word: string) => void
): void => {
  let word = "";
  for (let i = 0; i <= (list?.length ?? -1); i += 1) {
    const char = list?.[i] ?? " ";
    if (
      char !== " " &&
      char !== "\n" &&
      char !== "\t" &&
      char !== "\r" &&
      char !== "\f"
    ) {
      word += char;
    } else if (word !== "") {
      see(word);
      word = "";
    }
  }
};

const { escape: cssEscape } = CSS;
/** `value` as a selector's name, and as its string. */
export const escaped = (value: string): string =>
  call<string>(cssEscape, CSS, value);
export const quoted = (value: string): string => `"${escaped(value)}"`;
