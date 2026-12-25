/**
 * Which checkbox, radio or select a press of the person's is on (witness.ts,
 * {@link fieldsOn}): the field itself, or what the page draws in its
 * place, as the page's own markup says it. A script's change of that field alone answers the press.
 *
 * Read at the press, before any script of the page's hears it, from the
 * element pressed. A pressed control (a button, a link, a tab stop, a role)
 * speaks for itself alone, whatever holds it. The field is, in this order:
 *
 * 1. the one the press is in;
 * 2. the one the control or a word round it names: by `aria-controls`, by
 *    `aria-labelledby` (a kit's drawn checkbox is labelled by the field's own
 *    label), by being what the field is `aria-labelledby`, or by the
 *    `data-cawco-keeps` or `data-cawco-choice` of the field's name;
 * 3. the one its label is for (`<label>`, round it or by `for`), on through
 *    a drawn control the label is for;
 * 4. for a control whose role is the field's kind (`checkbox`, `switch`,
 *    `radio`), the field right beside it, or the one its nearest holder of a
 *    field holds, where it is the one such control there;
 * 5. for any other, the field it holds itself, and for words and shapes no
 *    control holds, the one their nearest holder holds: where that shares the
 *    holder with no other field and no control.
 *
 * By 4 and 5 a field is drawn only where it is itself unseen and has no
 * label of its own: else the person sees it, or its label, to press. What
 * names or holds several fields is on none of them. A holder that is the
 * page, or a part of it (a section, a form), draws no one field.
 */
import { OVERLAY_TOP } from "@cawco/core/house-root";
import {
  above,
  after,
  asElement,
  attr,
  before,
  byWord,
  call,
  eachBeside,
  eachWord,
  escaped,
  firstChild,
  firstIn,
  firstUnder,
  getterOf,
  is,
  near,
  nearestHolder,
  oneUnder,
  quoted,
} from "./natives";

/** The fields a script's `click()` changes as a person's would, and a select. */
const PICKED = "input[type=checkbox],input[type=radio],select";
/** Every field a person answers. */
const FIELDS =
  "input:not([type=hidden]),select,textarea,[contenteditable]:not([contenteditable=false])";
/** What a person presses for itself: a press on it is on nothing that holds it. */
const CONTROL =
  "button,a[href],summary,audio[controls],video[controls],[onclick],[tabindex]:not(input,select,textarea),[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=combobox],[role=checkbox],[role=switch],[role=menuitemcheckbox],[role=radio],[role=menuitemradio]";
const CHECKS = "[role=checkbox],[role=switch],[role=menuitemcheckbox]";
const RADIOS = "[role=radio],[role=menuitemradio]";
/** The page, and the parts it is made of. */
const PARTS =
  "html,body,main,section,article,aside,header,footer,nav,form,fieldset,dialog,[role=main],[role=region],[role=form],[role=dialog],[role=group],[role=radiogroup]";

const idOf = getterOf(Element.prototype, "id");
const typeOf = getterOf(HTMLInputElement.prototype, "type");
const controlOf = getterOf(HTMLLabelElement.prototype, "control");
const labelsOf = getterOf(HTMLInputElement.prototype, "labels");
const lengthOf = getterOf(NodeList.prototype, "length");
const { checkVisibility, getBoundingClientRect } = Element.prototype;
const { contains } = Node.prototype;
const holdsIt = (holder: Element, el: Element): boolean =>
  call<boolean>(contains, holder, el);
const widthOf = getterOf(DOMRectReadOnly.prototype, "width");
const heightOf = getterOf(DOMRectReadOnly.prototype, "height");
const rightOf = getterOf(DOMRectReadOnly.prototype, "right");
const styleOf = getComputedStyle;
const { getPropertyValue } = CSSStyleDeclaration.prototype;
const win = window;

/** Fields named one after another: the one, "several" where they differ, null for none. */
const only = () => {
  let found: Element | "several" | null = null;
  return {
    add: (one: Element) => {
      found = found === null || found === one ? one : "several";
    },
    found: () => found,
  };
};

/** The roles a control that stands for `field` is drawn with; none for a select, which no script changes as a person does. */
const drawnAs = (field: Element): string | null => {
  if (!is(field, "input")) {
    return null;
  }
  return call<string>(typeOf, field) === "radio" ? RADIOS : CHECKS;
};
const drawnBy = (field: Element | null, control: Element): boolean => {
  const kind = field && is(field, PICKED) ? drawnAs(field) : null;
  return kind !== null && is(control, kind);
};

/** Whether the person sees no field: another stands for it. */
const unseen = (field: Element): boolean => {
  const seen = call<boolean>(checkVisibility, field, {
    opacityProperty: true,
    visibilityProperty: true,
  });
  const box = call<DOMRect>(getBoundingClientRect, field);
  const style = call<CSSStyleDeclaration>(styleOf, win, field);
  const clip = call<string>(getPropertyValue, style, "clip");
  const path = call<string>(getPropertyValue, style, "clip-path");
  return (
    !seen ||
    call<number>(widthOf, box) <= 2 ||
    call<number>(heightOf, box) <= 2 ||
    call<number>(rightOf, box) <= 0 ||
    (clip !== "" && clip !== "auto") ||
    (path !== "" && path !== "none")
  );
};

/** A field named, by whom, and the rest of them. */
interface Named {
  by: Element;
  field: Element;
  rest: Named | null;
}
/** Of `names`, those another than `el` gave; each of its own told to `see`. */
const namesPast = (
  names: Named | null,
  el: Element,
  see: (field: Element) => void
): Named | null => {
  let left: Named | null = null;
  for (let one = names; one; one = one.rest) {
    if (one.by === el) {
      see(one.field);
    } else {
      left = { by: one.by, field: one.field, rest: left };
    }
  }
  return left;
};

/** Each element of `el`'s tree whose id is `id`, told to `see`: the browser keeps them by it. */
const eachWithId = (el: Element, id: string, see: (one: Element) => void) =>
  eachBeside(el, `#${escaped(id)}`, (one) => {
    // A page without a doctype reads `#a` as `#A` too.
    if (call<string>(idOf, one) === id) {
      see(one);
    }
  });

/** Whether `el`, whose child on the way up `read` holds no control but `control`, holds another. */
const holdsOther = (
  el: Element,
  read: Element | null,
  control: Element | null
): boolean => {
  if (!read) {
    return firstUnder(el, CONTROL) !== null;
  }
  for (let one = firstChild(el); one; one = after(one)) {
    if (
      one === read ? one !== control && is(one, CONTROL) : firstIn(one, CONTROL)
    ) {
      return true;
    }
  }
  return false;
};

/**
 * What the pressed element or one round it names, up to a holder of any
 * control but the one pressed (2 above). The names are read first: most
 * presses stand in none, and need no look at what else the page holds.
 */
const named = (
  from: Element,
  control: Element | null
): Element | "several" | null => {
  /** The fields named, each with who names it. */
  let names = null as Named | null;
  const add = (by: Element, field: Element) => {
    names = { by, field, rest: names };
  };
  /** The element `id` names: a field, or a field's label. */
  const byId = (by: Element, id: string) =>
    eachWithId(from, id, (one) => {
      const field = is(one, "label") ? asElement(call(controlOf, one)) : one;
      if (field && is(field, PICKED)) {
        add(by, field);
      }
    });
  const byName = (by: Element, name: string) => {
    const see = (one: Element) => {
      if (
        is(one, PICKED) &&
        (attr(one, "name") || call<string>(idOf, one)) === name
      ) {
        add(by, one);
      }
    };
    eachBeside(from, `input[name=${quoted(name)}]`, see);
    eachBeside(from, `select[name=${quoted(name)}]`, see);
    eachWithId(from, name, see);
  };
  /** Who has each id on the way up: the fields they label are asked for once, as each asking reads the page. */
  const passed = byWord<Element>();
  let anyPassed = false;
  for (let el: Element | null = from; el && !is(el, PARTS); el = above(el)) {
    const by = el;
    eachWord(attr(el, "aria-controls"), (id) => byId(by, id));
    if (el === control) {
      eachWord(attr(el, "aria-labelledby"), (id) => byId(by, id));
    }
    const own = call<string>(idOf, el);
    if (own) {
      passed[own] ??= el;
      anyPassed = true;
    }
    eachWord(attr(el, "data-cawco-keeps"), (name) => byName(by, name));
    const choice = attr(el, "data-cawco-choice");
    if (choice) {
      byName(by, choice);
    }
  }
  if (anyPassed) {
    const labelled = (one: Element) => {
      if (is(one, PICKED)) {
        eachWord(attr(one, "aria-labelledby"), (id) => {
          const by = passed[id];
          if (by) {
            add(by, one);
          }
        });
      }
    };
    // Two reads: a browser finds one tag's own faster than a list's.
    eachBeside(from, "input[aria-labelledby]", labelled);
    eachBeside(from, "select[aria-labelledby]", labelled);
  }
  const found = only();
  let read: Element | null = null;
  for (let el: Element | null = from; el && names; el = above(el)) {
    if (holdsOther(el, read, control)) {
      break;
    }
    names = namesPast(names, el, found.add);
    read = el;
  }
  return found.found();
};

/** Whether nothing but what stands for it shows the person `field`. */
const drawnOver = (field: Element): boolean => {
  const labels = is(field, "input")
    ? call<NodeList | null>(labelsOf, field)
    : null;
  return (
    (labels === null || call<number>(lengthOf, labels) === 0) && unseen(field)
  );
};

/** The field `control`, drawn as its kind is, stands for (4 above). */
const drawnFor = (control: Element): Element | null => {
  if (!(is(control, CHECKS) || is(control, RADIOS))) {
    return null;
  }
  const beside = (step: typeof after): Element | null => {
    const field = step(control);
    return field && drawnBy(field, control) && drawnOver(field) ? field : null;
  };
  const next = beside(after) ?? beside(before);
  if (next) {
    return next;
  }
  const holder = nearestHolder(above(control), PICKED, "body");
  if (!holder || holder.held === "several") {
    return null;
  }
  const field = holder.held;
  return drawnBy(field, control) &&
    oneUnder(holder.el, drawnAs(field) ?? "") === control &&
    drawnOver(field)
    ? field
    : null;
};

/** What a page holds beside what it draws. */
const UNDRAWN = `script,style,template,link,meta,noscript,${OVERLAY_TOP}`;
/** Whether anything the page draws stands past `el`, a `step` at a time. */
const drawnPast = (el: Element, step: typeof after): boolean => {
  let other = step(el);
  while (other && is(other, UNDRAWN)) {
    other = step(other);
  }
  return other !== null;
};
/** Whether all the page draws stands in `el`: a framework's root. */
const holdsPage = (el: Element): boolean => {
  for (let at: Element | null = el; at && !is(at, "body"); at = above(at)) {
    if (drawnPast(at, after) || drawnPast(at, before)) {
      return false;
    }
  }
  return true;
};

/** Whether `el` is the drawing of `field`, the one field it holds (5 above). */
const draws = (
  el: Element,
  field: Element | "several" | null
): field is Element =>
  field !== null &&
  field !== "several" &&
  is(field, PICKED) &&
  !holdsPage(el) &&
  drawnOver(field) &&
  firstUnder(el, CONTROL) === null;

/** What a press is on. */
export interface PressedOn {
  /** The field the press is in or beside: the one the nearest holder of a field holds alone, whose text a script may write as the press goes by (an editor's own bar). */
  beside: Element | null;
  /** The checkbox, radio or select it is on; null for none, or for several. */
  field: Element | null;
}

/** The field `control`, pressed, stands for: by its role (4 above), or as what holds it (5). */
const standsFor = (control: Element): Element | null => {
  const drawn = drawnFor(control);
  if (drawn) {
    return drawn;
  }
  const held = oneUnder(control, FIELDS);
  return draws(control, held) ? held : null;
};

/** The field `holder`, the nearest of a field round the words `from`, is the drawing of (5 above). */
const drawnRound = (
  from: Element,
  holder: ReturnType<typeof nearestHolder>
): Element | null => {
  if (!holder) {
    return null;
  }
  const { el, held } = holder;
  const part = near(from, PARTS);
  // What draws a field stands lower than any part of the page.
  const lower = !part || (part !== el && holdsIt(part, el));
  return lower && draws(el, held) ? held : null;
};

/** The field a press on `from`, in no field, is on; `holder` is the nearest holder of a field. */
const pressedField = (
  from: Element,
  holder: ReturnType<typeof nearestHolder>
): Element | null => {
  let control = near(from, CONTROL);
  const label = near(from, "label");
  if (control && label && (control === label || holdsIt(control, label))) {
    // The label is what was pressed, in whatever holds it.
    control = null;
  }
  const said = named(from, control);
  if (said !== null) {
    return said === "several" ? null : said;
  }
  if (!control && label) {
    const labelled = asElement(call(controlOf, label));
    if (!(labelled && is(labelled, CONTROL))) {
      return labelled && is(labelled, PICKED) ? labelled : null;
    }
    control = labelled;
  }
  return control ? standsFor(control) : drawnRound(from, holder);
};

/** What a press on `from` is on; its `field` is left out where `drawn` is false, for a key that presses nothing. */
export const fieldsOn = (from: Element, drawn: boolean): PressedOn => {
  const inside = near(from, FIELDS);
  if (inside) {
    return {
      beside: inside,
      field: drawn && is(inside, PICKED) ? inside : null,
    };
  }
  const holder = nearestHolder(from, FIELDS);
  return {
    beside: holder && holder.held !== "several" ? holder.held : null,
    field: drawn ? pressedField(from, holder) : null,
  };
};
