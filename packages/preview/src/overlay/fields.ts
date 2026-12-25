/**
 * Every field of a page is state (Projects spec §5.10): each `input`,
 * `select`, `textarea` and `[contenteditable]` with a `name` or an `id` is
 * kept in the artifact's `state` under that name, in the entry shape a
 * choice has. Radios of one name are one choice and checkboxes of one name
 * one list, as in a form; text fields, or selects, of one name are each
 * their own, kept under the name and what tells each apart
 * ({@link ownKeys}). A radio group, a set of checkboxes and a select keep the
 * values picked as `options`; the rest keep their text as `value`. Typing
 * is written once it pauses ({@link TYPING_MS}); a `change` is written at
 * once. Fields are filled from the doc when the page loads, after a morph,
 * and when another view or the agent changes them, except the one being
 * typed in. Only the person's own typing and changes are kept: an event a
 * script dispatched is not trusted, and writes nothing.
 *
 * Passwords, files, hidden inputs and buttons are not kept: they are not
 * answers, and a password is never the agent's to read. Nor is a field
 * marked `data-cawco-unkept`: one whose words reach the artifact another
 * way (a decision card's note, through `cawco.note`), or a field that is
 * no answer at all (a text field's measuring twin, dashboard autosize),
 * each named by its id all the same, as every field of a page is. Nor is any
 * on a decision page: its cards keep their own (`cawco.note`,
 * `cawco.words`), and the rest are a project's components' fields.
 *
 * What the doc doesn't keep of a page the person filled still outlives its
 * next revision, in this view ({@link holdTyped}): a field with no name or
 * id, one that is not kept, an editable element's lines, and what was typed since the last pause.
 */
import type { ChoiceEntry } from "@cawco/core/choices";
import { type Box, boxed } from "./credit";
import { partKey } from "./field-key";
import { cardsOf } from "./trees";

const FIELDS = "input, select, textarea, [contenteditable]";

/** Inputs that are not an answer to keep. Our call. */
const UNKEPT = new Set([
  "button",
  "file",
  "hidden",
  "image",
  "password",
  "reset",
  "submit",
]);

/** How long typing pauses before it is written: the brief's 300 ms. */
const TYPING_MS = 300;

type Kept = { options: string[] } | { value: string };

const isChoice = (el: Element): el is HTMLInputElement =>
  el instanceof HTMLInputElement &&
  (el.type === "radio" || el.type === "checkbox");

/** A field typed into: its text is the person's while it has focus. */
const isText = (el: Element): boolean =>
  !(isChoice(el) || el instanceof HTMLSelectElement);

/** The name a field is kept by, or null when it is not kept. */
function nameOf(el: Element): string | null {
  if (
    !el.matches(FIELDS) ||
    el.hasAttribute("data-cawco-unkept") ||
    cardsOf(document)
  ) {
    return null;
  }
  if (el instanceof HTMLInputElement && UNKEPT.has(el.type)) {
    return null;
  }
  const control =
    el instanceof HTMLInputElement ||
    el instanceof HTMLSelectElement ||
    el instanceof HTMLTextAreaElement;
  if (!(control || (el as HTMLElement).isContentEditable)) {
    return null;
  }
  return el.getAttribute("name") || el.id || null;
}

/** What tells a field apart when others have its name: its id, and its label's words. */
const markedBy = (el: Element): string[] => {
  const id = el.hasAttribute("name") ? el.id : "";
  return [id, labelOf(el)].filter((mark) => mark !== "");
};

/** The kept fields of each name that hold an answer each, in the page's order: its text fields, and apart from them its selects. */
type Named = Map<string, Element[]>;

const namedAs = (el: Element, name: string): string =>
  `${el instanceof HTMLSelectElement ? "select" : "text"}\u0000${name}`;

const namedNow = (): Named => {
  const named: Named = new Map();
  for (const el of document.querySelectorAll(FIELDS)) {
    const name = isChoice(el) ? null : nameOf(el);
    if (name) {
      const key = namedAs(el, name);
      named.set(key, [...(named.get(key) ?? []), el]);
    }
  }
  return named;
};

/**
 * The keys that can only be field `el`'s, the one it is written under first;
 * none when it is not kept. Alone under its name, its name; with others,
 * the name and its id, else its label's words, else its place among them.
 * What was kept under the name alone, before each had its own key or before
 * a second field took the name, could be any one's of several, and is none's.
 */
const ownKeys = (el: Element, named = namedNow()): string[] => {
  const name = nameOf(el);
  if (!name || isChoice(el)) {
    return name ? [name] : [];
  }
  const alike = named.get(namedAs(el, name)) ?? [el];
  const own = markedBy(el)
    .filter((mark) =>
      alike.every((one) => one === el || !markedBy(one).includes(mark))
    )
    .map((mark) => partKey(name, mark));
  if (alike.length === 1) {
    return [name, ...own];
  }
  return own.length > 0 ? own : [partKey(name, String(alike.indexOf(el) + 1))];
};

/** The radios or checkboxes that answer together: the same name, or the one alone. */
const groupOf = (el: HTMLInputElement): HTMLInputElement[] =>
  el.name
    ? [
        ...document.querySelectorAll<HTMLInputElement>(
          `input[type="${el.type}"][name="${CSS.escape(el.name)}"]`
        ),
      ]
    : [el];

/** Checkbox `el` as the person left it, among those of its name. */
const boxOf = (el: HTMLInputElement): Box => {
  const boxes = groupOf(el);
  return {
    given: boxes
      .filter((one) => one.checked && one.defaultChecked)
      .map((one) => one.value),
    on: boxes.some((one) => one.checked && one.value === el.value),
    option: el.value,
    values: boxes.map((one) => one.value),
  };
};

/** What a field holds now, as its entry keeps it; of checkboxes of one name, the person's change of `el` over what they kept `before`. */
function keptOf(el: Element, before: readonly string[] | undefined): Kept {
  if (isChoice(el) && el.type === "checkbox") {
    return { options: boxed(before, boxOf(el)) };
  }
  if (isChoice(el)) {
    return {
      options: groupOf(el)
        .filter((one) => one.checked)
        .map((one) => one.value),
    };
  }
  if (el instanceof HTMLSelectElement) {
    return { options: [...el.selectedOptions].map((option) => option.value) };
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return { value: el.value };
  }
  return { value: el.textContent ?? "" };
}

/** The text an entry's value is in a field; null when it is not text. */
const textOf = (value: unknown): string | null => {
  if (value === null || value === undefined) {
    return "";
  }
  return typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
    ? String(value)
    : null;
};

/** Sets one field from its entry. */
function fill(el: Element, entry: ChoiceEntry) {
  if (isChoice(el)) {
    el.checked = entry.options.includes(el.value);
    return;
  }
  if (el instanceof HTMLSelectElement) {
    for (const option of el.options) {
      option.selected = entry.options.includes(option.value);
    }
    return;
  }
  const text = textOf(entry.value);
  if (text === null) {
    return;
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.value !== text) {
      el.value = text;
    }
  } else if (el.textContent !== text) {
    el.textContent = text;
  }
}

/** Typing waiting for its pause, by key: `write` writes it now. */
const typing = new Map<
  string,
  { timer: ReturnType<typeof setTimeout>; write: () => void }
>();

/** The fields the person changed in this view: by their own act alone, as {@link trackFields} hears it. */
const changed = new Set<Element>();

/** The words of a field's label, or its `aria-label`, on one line; "" with neither. */
const labelOf = (el: Element): string => {
  const label =
    "labels" in el ? (el as HTMLInputElement).labels?.[0] : undefined;
  const words = label
    ? [...textsOf(label)].map((text) => text.data).join("")
    : "";
  return (el.getAttribute("aria-label") || words)
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim();
};

/** The text in `label` that is no field's own (a select's options, a text area's words). */
function* textsOf(label: Element): Generator<Text> {
  for (const node of label.childNodes) {
    if (node instanceof Text) {
      yield node;
    } else if (node instanceof Element && !node.matches(FIELDS)) {
      yield* textsOf(node);
    }
  }
}

/** What a field is called on the page: its id, its name, or its label's own words. */
const calledOf = (el: Element): string =>
  el.id || el.getAttribute("name") || labelOf(el);

/** What kind of answer a field takes: a choice's is one value of its group. */
const kindOf = (el: Element): string => {
  if (isChoice(el)) {
    return `${el.type} ${el.value}`;
  }
  if (el instanceof HTMLSelectElement) {
    return "select";
  }
  return "value" in el ? "text" : "editable";
};

/**
 * The page's fields by what each is to the person: its kind, what it is
 * called, and which of those alike it is. A morph matches nodes by their
 * place, so a field added above another takes over its node: by this a
 * field is found again whatever node it stands on.
 */
const fieldsNow = (): Map<string, Element> => {
  const found = new Map<string, Element>();
  const alike = new Map<string, number>();
  for (const el of document.querySelectorAll(FIELDS)) {
    const key = `${kindOf(el)}\u0000${calledOf(el)}`;
    const nth = alike.get(key) ?? 0;
    alike.set(key, nth + 1);
    found.set(`${key}\u0000${nth}`, el);
  }
  return found;
};

/** What `el` holds, to put into the field that stands for it after a morph. */
const putterOf = (el: Element): ((into: Element) => void) => {
  if (isChoice(el)) {
    const { checked } = el;
    return (into) => {
      // A radio let go of is another's pick, which is put back by itself.
      if (isChoice(into) && (checked || into.type === "checkbox")) {
        into.checked = checked;
      }
    };
  }
  if (el instanceof HTMLSelectElement) {
    const picked = new Set([...el.selectedOptions].map((one) => one.value));
    return (into) => {
      const options =
        into instanceof HTMLSelectElement ? [...into.options] : [];
      // Its pick left out of the new page, the page's own stands.
      if (picked.size > 0 && !options.some((one) => picked.has(one.value))) {
        return;
      }
      for (const option of options) {
        option.selected = picked.has(option.value);
      }
    };
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const { value } = el;
    return (into) => {
      if ("value" in into && into.value !== value) {
        into.value = value;
      }
    };
  }
  const html = el.innerHTML;
  const written = el.cloneNode(true);
  return (into) => {
    if (into.innerHTML !== html) {
      into.replaceChildren(...written.childNodes);
    }
  };
};

/**
 * Takes what the person changed in this view before a morph; what it answers
 * puts each back once the page is morphed and filled from the doc. A field
 * they never touched has the new page's value, and one it leaves out is gone.
 */
export function holdTyped(): () => void {
  // Written while each still stands on the node it was typed in.
  for (const { write } of [...typing.values()]) {
    write();
  }
  const held = [...fieldsNow()].flatMap(([key, el]) =>
    // A picked file is no script's to set, and the morph leaves it alone.
    changed.has(el) && !el.matches("input[type=file]")
      ? [{ key, put: putterOf(el) }]
      : []
  );
  changed.clear();
  return () => {
    const now = fieldsNow();
    for (const { key, put } of held) {
      const into = now.get(key);
      if (into) {
        put(into);
        changed.add(into);
      }
    }
  };
}

/** Every kept field of the page, by the key it is written under: what it is called. */
export const namedFields = (): Record<string, string> => {
  const named = namedNow();
  return Object.fromEntries(
    [...document.querySelectorAll(FIELDS)].flatMap((el) => {
      const [key] = ownKeys(el, named);
      return key ? [[key, isChoice(el) ? key : labelOf(el) || key]] : [];
    })
  );
};

/**
 * Fills every kept field from `state` (only those at `keys` when given),
 * leaving alone the one being typed in and any whose typing is not yet
 * written.
 */
export function fillFields(
  state: Record<string, ChoiceEntry>,
  keys: Set<string> | null = null
) {
  const active = document.activeElement;
  const named = namedNow();
  for (const el of document.querySelectorAll(FIELDS)) {
    const own = ownKeys(el, named);
    const [entry] = own
      .flatMap((key) => state[key] ?? [])
      .sort((a, b) => b.at.localeCompare(a.at));
    if (
      !entry ||
      (keys && !own.some((key) => keys.has(key))) ||
      own.some((key) => typing.has(key)) ||
      (el === active && isText(el))
    ) {
      continue;
    }
    fill(el, entry);
  }
}

/** Starts keeping every field's changes, each handed to `write` with what the field holds, which answers whether it was kept; `before` is what its key keeps, and `heard` hears its text at each key, before typing pauses. */
export function trackFields(
  before: (key: string) => ChoiceEntry | undefined,
  heard: (key: string, text: string) => void,
  write: (key: string, kept: Kept, el: Element) => boolean
) {
  const now = (el: Element, key: string) => {
    clearTimeout(typing.get(key)?.timer);
    typing.delete(key);
    const kept = keptOf(el, before(key)?.options);
    if (write(key, kept, el) && isChoice(el) && "options" in kept) {
      // A box a script moved beside the person's own stands as it is kept.
      for (const one of groupOf(el)) {
        const ticked = kept.options.includes(one.value);
        if (one.value !== el.value && one.checked !== ticked) {
          one.checked = ticked;
        }
      }
    }
  };
  window.addEventListener(
    "input",
    (event) => {
      const el = event.target;
      // The person's own typing alone: an `input` a script dispatched is never trusted.
      if (!(event.isTrusted && el instanceof Element)) {
        return;
      }
      changed.add(el);
      const [key] = ownKeys(el);
      // A pick's `change` follows its `input` at once and writes it.
      if (!key || isChoice(el) || el instanceof HTMLSelectElement) {
        return;
      }
      const text = keptOf(el, undefined);
      if ("value" in text) {
        heard(key, text.value);
      }
      clearTimeout(typing.get(key)?.timer);
      const written = () => now(el, key);
      typing.set(key, {
        timer: setTimeout(written, TYPING_MS),
        write: written,
      });
    },
    true
  );
  // A form's reset gives its fields back to the page.
  window.addEventListener("reset", ({ target }) => {
    if (target instanceof HTMLFormElement) {
      for (const el of target.elements) {
        changed.delete(el);
      }
    }
  });
  window.addEventListener(
    "change",
    (event) => {
      const el = event.target;
      const [key] = el instanceof Element ? ownKeys(el) : [];
      // The person's own change alone: one a script dispatched (or a `click()` it called on a radio) is never trusted.
      if (event.isTrusted && el instanceof Element && key) {
        now(el, key);
      }
    },
    true
  );
}
