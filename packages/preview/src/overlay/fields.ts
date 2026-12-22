/**
 * Every field of a page is state (Projects spec §5.10): each `input`,
 * `select`, `textarea` and `[contenteditable]` with a `name` or an `id` is
 * kept in the artifact's `state` under that name, in the entry shape a
 * choice has. A radio group, a set of checkboxes and a select keep the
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
 * id, one that is not kept, one of several under one name, an editable
 * element's lines, and what was typed since the last pause.
 */
import type { ChoiceEntry } from "@cawco/core/choices";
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

/** The key a field is kept under, or null when it is not kept. */
function keyOf(el: Element): string | null {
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

/** The radios or checkboxes that answer together: the same name, or the one alone. */
const groupOf = (el: HTMLInputElement): HTMLInputElement[] =>
  el.name
    ? [
        ...document.querySelectorAll<HTMLInputElement>(
          `input[type="${el.type}"][name="${CSS.escape(el.name)}"]`
        ),
      ]
    : [el];

/** What a field holds now, as its entry keeps it. */
function keptOf(el: Element): Kept {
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

/** What a field is called on the page: its id, its name, or its label's own words. */
const calledOf = (el: Element): string =>
  el.id ||
  el.getAttribute("name") ||
  el.getAttribute("aria-label") ||
  ("labels" in el
    ? [...((el as HTMLInputElement).labels?.[0]?.childNodes ?? [])]
        .flatMap((node) => (node instanceof Text ? [node.data] : []))
        .join("")
        .trim()
    : "");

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
  for (const el of document.querySelectorAll(FIELDS)) {
    const key = keyOf(el);
    const entry = key === null ? undefined : state[key];
    if (
      !(key && entry) ||
      (keys && !keys.has(key)) ||
      typing.has(key) ||
      (el === active && isText(el))
    ) {
      continue;
    }
    fill(el, entry);
  }
}

/** Starts keeping every field's changes, each handed to `write` with what the field holds. */
export function trackFields(
  write: (key: string, kept: Kept, el: Element) => void
) {
  const now = (el: Element, key: string) => {
    clearTimeout(typing.get(key)?.timer);
    typing.delete(key);
    write(key, keptOf(el), el);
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
      const key = keyOf(el);
      // A pick's `change` follows its `input` at once and writes it.
      if (!key || isChoice(el) || el instanceof HTMLSelectElement) {
        return;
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
      const key = el instanceof Element ? keyOf(el) : null;
      // The person's own change alone: one a script dispatched (or a `click()` it called on a radio) is never trusted.
      if (event.isTrusted && el instanceof Element && key) {
        now(el, key);
      }
    },
    true
  );
}
