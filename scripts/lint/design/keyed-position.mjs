// house/keyed-position: a class whose styled element is picked by its place
// among its siblings (`:first-child`, `:last-child`, `:only-child`,
// `:nth-*`, `:*-of-type`) names that element by a class, an id or an
// attribute of its own as well.
//
// WebKit tests such a selector against every element whose ancestors pass
// its quick ancestor filter, and flags each tested element's parent as
// depending on its children's places, whether the selector matched or not.
// A child put in or taken out at either end of a flagged parent then
// restyles the whole subtree of the child beside it
// (ChildChangeInvalidation::checkForSiblingStyleChanges,
// `invalidateStyleForSubtree`). In the dashboard every parent was flagged,
// and one div put in beside the rail's list restyled the whole list: about
// 800 ms at 400 extra rows in Linux WebKit, against 13 ms once three such
// classes named their element. The ancestor filter is a bloom filter, so
// which of them get through depends on the classes of the page around
// them: the rule holds every one.
//
// Reported, as Tailwind compiles the class: a positional pseudo-class in
// the selector's last compound, the element it styles, where that compound
// names nothing of its own at its own level: no tag, class, id or attribute
// (a nested rule's `&` read as its parent). A `:is()` or `:where()` around
// the parent names nothing of the child (`*:last:` compiles to
// `:is(.x > *):last-child`); one every alternative of which names its
// element does (a group variant's `:is(:where(.group) .x)`). A `:has()`
// asks of others, and is not read. `last:x` (`.last\:x:last-child`) is
// named by its own class, and stands. A tag names its element here, though
// it narrows the test only to that tag (`> div:first-child` still tested
// every div of the page).
//
// Tailwind Typography's sizes (`prose`, `prose-sm`, …) stand: the house's
// rhythm keys the gap above a block on `> :not(:first-child)`
// (typography.config.ts) because the sibling run it replaced, a `+ *`,
// had Chromium restyle a whole reply for every block streamed in (2,645
// elements and 22 ms for one paragraph; 9,897 elements and 106 ms on a long
// answer). Those rules are the plugin's own, gated by the `.prose` ancestor.
import { sitesOf } from "./classes.mjs";
import { selectorsOf, splitVariants } from "./tailwind.mjs";

/** A pseudo-class that picks an element by its place among its siblings. */
const POSITIONAL =
  /^(?:first-child|last-child|only-child|first-of-type|last-of-type|only-of-type|nth-child|nth-last-child|nth-of-type|nth-last-of-type)$/u;

/** Tailwind Typography's own sizes: their rules stand (above). */
const TYPOGRAPHY = /^prose(?:-(?:sm|base|lg|xl|2xl|invert))?$/u;

/** What parts a selector into compounds (a combinator), and a list into its alternatives. */
const COMBINATOR = /[\s>+~]/u;
const COMMA = /,/u;
/** The pseudo-class a compound's own part ends on. */
const LAST_PSEUDO = /:([\w-]+)$/u;
/** A pseudo-class or pseudo-element's name, and what is left a name of the element. */
const PSEUDO = /::?[\w-]+/gu;
const NAMES_ELEMENT = /^[a-z]|[.#[]/iu;

/** A selector cut at each top-level `,` (`list`) or at each top-level combinator (`complex`). */
function cut(selector, at) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i += 1) {
    const c = selector[i];
    if (c === "\\") {
      i += 1;
    } else if (c === "(" || c === "[") {
      depth += 1;
    } else if (c === ")" || c === "]") {
      depth -= 1;
    } else if (depth === 0 && at.test(c)) {
      out.push(selector.slice(from, i));
      from = i + 1;
    }
  }
  out.push(selector.slice(from));
  return out.map((part) => part.trim()).filter(Boolean);
}

/** The compound a complex selector styles: its last. */
const subjectOf = (selector) => cut(selector, COMBINATOR).at(-1) ?? "";

/**
 * A compound read into its own level (what is not inside a function's
 * parentheses) and its pseudo-class functions with their arguments.
 */
function readCompound(compound) {
  let own = "";
  const calls = [];
  for (let i = 0; i < compound.length; i += 1) {
    const c = compound[i];
    if (c === "\\") {
      own += c + (compound[i + 1] ?? "");
      i += 1;
      continue;
    }
    if (c !== "(") {
      own += c;
      continue;
    }
    const name = LAST_PSEUDO.exec(own)?.[1] ?? "";
    let depth = 1;
    let j = i + 1;
    for (; j < compound.length && depth > 0; j += 1) {
      if (compound[j] === "\\") {
        j += 1;
      } else if (compound[j] === "(") {
        depth += 1;
      } else if (compound[j] === ")") {
        depth -= 1;
      }
    }
    calls.push({ name, args: compound.slice(i + 1, j - 1) });
    i = j - 1;
  }
  return { own, calls };
}

/** The compounds a selector-list argument styles, one per alternative. */
const subjectsOf = (args) => cut(args, COMMA).map(subjectOf);

/** Whether a compound picks its element by its place, here or in a `:not`, `:is` or `:where` it carries (never a `:has`, which asks of others). */
function placed(compound) {
  const { own, calls } = readCompound(compound);
  const names = [...own.matchAll(/:([\w-]+)/gu)].map((m) => m[1]);
  if (names.some((name) => POSITIONAL.test(name))) {
    return true;
  }
  return calls.some(
    (call) =>
      ["not", "is", "where"].includes(call.name) &&
      subjectsOf(call.args).some(placed)
  );
}

/** Whether a compound names its element by a tag, a class, an id or an attribute: at its own level, or in an `:is` or `:where` every alternative of which does. */
function named(compound) {
  const { own, calls } = readCompound(compound);
  if (NAMES_ELEMENT.test(own.replace(PSEUDO, ""))) {
    return true;
  }
  return calls.some(
    (call) =>
      ["is", "where"].includes(call.name) && subjectsOf(call.args).every(named)
  );
}

/** The selector of a class that picks its element by place alone, if any. */
function placedAlone(token) {
  for (const selector of selectorsOf(token)) {
    for (const part of cut(selector, COMMA)) {
      const subject = subjectOf(part);
      if (placed(subject) && !named(subject)) {
        return part;
      }
    }
  }
  return null;
}

/** The findings of house/keyed-position in a file. */
export function keyedPositions(model) {
  const findings = [];
  for (const site of sitesOf(model, { follow: false })) {
    for (const entry of site.entries) {
      if (TYPOGRAPHY.test(splitVariants(entry.name).base)) {
        continue;
      }
      const selector = placedAlone(entry.name);
      if (selector) {
        findings.push({
          start: entry.start,
          end: entry.end,
          message: `"${entry.name}" styles the element it picks by its place alone (\`${selector}\`): WebKit tests that place on elements across the page and flags their parents, and a child put in beside a long list then restyles the whole list. Name the element by a class, an id or an attribute of its own as well (\`[&>.x:last-child]\`, \`*:data-x:\`).`,
        });
      }
    }
  }
  return findings;
}
