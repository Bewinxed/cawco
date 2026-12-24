/**
 * Which checkbox, radio or select a press of the person's is on (witness.ts,
 * {@link pressedField}): the field itself, or what the page draws in its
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
  asElement,
  attr,
  call,
  eachBeside,
  getterOf,
  is,
  near,
  oneUnder,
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
const nextOf = getterOf(Element.prototype, "nextElementSibling");
const beforeOf = getterOf(Element.prototype, "previousElementSibling");
const { checkVisibility, getBoundingClientRect } = Element.prototype;
const { contains } = Node.prototype;
const holdsIt = (holder: Element, el: Element): boolean =>
  call<boolean>(contains, holder, el);
const widthOf = getterOf(DOMRectReadOnly.prototype, "width");
const heightOf = getterOf(DOMRectReadOnly.prototype, "height");
const rightOf = getterOf(DOMRectReadOnly.prototype, "right");
const styleOf = getComputedStyle;
const { getPropertyValue } = CSSStyleDeclaration.prototype;
const { escape: cssEscape } = CSS;
const win = window;

const quoted = (value: string): string =>
  `"${call<string>(cssEscape, CSS, value)}"`;

/** The words of `list`, a space-separated attribute, each told to `see`. */
const eachWord = (list: string | null, see: (word: string) => void): void => {
  let word = "";
  for (let i = 0; i <= (list?.length ?? -1); i += 1) {
    const char = list?.[i] ?? " ";
    if (char !== " " && char !== "\n" && char !== "\t") {
      word += char;
    } else if (word !== "") {
      see(word);
      word = "";
    }
  }
};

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

/** What the pressed element or one round it names, up to a holder of any control but the one pressed (2 above). */
const named = (
  from: Element,
  control: Element | null
): Element | "several" | null => {
  const found = only();
  /** The element `id` names: a field, or a field's label. */
  const byId = (id: string) =>
    eachBeside(from, `[id=${quoted(id)}]`, (one) => {
      const field = is(one, "label") ? asElement(call(controlOf, one)) : one;
      if (field && is(field, PICKED)) {
        found.add(field);
      }
    });
  const byName = (name: string) =>
    eachBeside(from, PICKED, (one) => {
      if ((attr(one, "name") || call<string>(idOf, one)) === name) {
        found.add(one);
      }
    });
  for (let el: Element | null = from; el && !is(el, PARTS); el = above(el)) {
    const held = oneUnder(el, CONTROL);
    if (held !== null && held !== control) {
      break;
    }
    eachWord(attr(el, "aria-controls"), byId);
    if (el === control) {
      eachWord(attr(el, "aria-labelledby"), byId);
    }
    const id = call<string>(idOf, el);
    if (id) {
      eachBeside(from, `[aria-labelledby~=${quoted(id)}]`, (one) => {
        if (is(one, PICKED)) {
          found.add(one);
        }
      });
    }
    eachWord(attr(el, "data-cawco-keeps"), byName);
    const choice = attr(el, "data-cawco-choice");
    if (choice) {
      byName(choice);
    }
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
  const beside = (step: typeof nextOf): Element | null => {
    const field = asElement(call(step, control));
    return field && drawnBy(field, control) && drawnOver(field) ? field : null;
  };
  const next = beside(nextOf) ?? beside(beforeOf);
  if (next) {
    return next;
  }
  for (let el = above(control); el && !is(el, "body"); el = above(el)) {
    const field = oneUnder(el, PICKED);
    if (field !== null) {
      return field !== "several" &&
        drawnBy(field, control) &&
        oneUnder(el, drawnAs(field) ?? "") === control &&
        drawnOver(field)
        ? field
        : null;
    }
  }
  return null;
};

/** What a page holds beside what it draws. */
const UNDRAWN = `script,style,template,link,meta,noscript,${OVERLAY_TOP}`;
/** Whether anything the page draws stands past `el`, a `step` at a time. */
const drawnPast = (el: Element, step: typeof nextOf): boolean => {
  let other = asElement(call(step, el));
  while (other && is(other, UNDRAWN)) {
    other = asElement(call(step, other));
  }
  return other !== null;
};
/** Whether all the page draws stands in `el`: a framework's root. */
const holdsPage = (el: Element): boolean => {
  for (let at: Element | null = el; at && !is(at, "body"); at = above(at)) {
    if (drawnPast(at, nextOf) || drawnPast(at, beforeOf)) {
      return false;
    }
  }
  return true;
};

/** The field `el` holds as its drawing (5 above): undefined where it holds none. */
const drawnIn = (el: Element): Element | null | undefined => {
  const field = oneUnder(el, FIELDS);
  if (field === null) {
    return;
  }
  return field !== "several" &&
    is(field, PICKED) &&
    oneUnder(el, CONTROL) === null &&
    !holdsPage(el) &&
    drawnOver(field)
    ? field
    : null;
};
/** The field the nearest holder of `from`'s words draws. */
const heldWith = (from: Element): Element | null => {
  for (let el: Element | null = from; el && !is(el, PARTS); el = above(el)) {
    const field = drawnIn(el);
    if (field !== undefined) {
      return field;
    }
  }
  return null;
};

/** The field a press on `from` is in or beside: the one the nearest holder of a field holds alone, whose text a script may write as the press goes by (an editor's own bar). */
export const besideField = (from: Element): Element | null => {
  const inside = near(from, FIELDS);
  if (inside) {
    return inside;
  }
  for (let el: Element | null = from; el; el = above(el)) {
    const field = oneUnder(el, FIELDS);
    if (field !== null) {
      return field === "several" ? null : field;
    }
  }
  return null;
};

/** The field a press on `from` is on; null for none, or for several. */
export const pressedField = (from: Element): Element | null => {
  const inside = near(from, FIELDS);
  if (inside) {
    return is(inside, PICKED) ? inside : null;
  }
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
  return control
    ? (drawnFor(control) ?? drawnIn(control) ?? null)
    : heldWith(from);
};
