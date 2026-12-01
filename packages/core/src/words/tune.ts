/**
 * Tune's words (core stage-tune.ts): why a scope can't be written, each a
 * sentence naming what blocks it, which the design graph's Controls face
 * shows on the sunk value beside the other scope or Ask the agent; the
 * note a source carries; and the pin the agent gets when the person asks
 * it instead. A place is `file:line`; a class or value of the project's own
 * is set in backticks.
 */
const SPACES = /\s+/gu;

export const tuneWords = {
  /** The class is built by code the trace can't follow (a template with parts, data, a spread). */
  computed: (code: string, at: string) =>
    `${at} builds this class in code (\`${code}\`).`,
  /** An object key that is a variable's own name (`{ active }`). */
  shorthandKey: (name: string, at: string) =>
    `${at} takes the class name from the variable \`${name}\`.`,
  /** The element's class isn't written in any file the trace reached. */
  notFound: (name: string, at: string) =>
    `\`${name}\` isn't in ${at} or anything it reads.`,
  /** The element carries no source line (an app whose framework marks none). */
  noStamp:
    "Elements have no source lines. Add the stamp plugin to this app's dev config.",
  /** Its rule is in a sheet of another origin, which a page can't read. */
  crossOrigin: (sheet: string) => `This page can't read ${sheet}.`,
  /** Its rule is in a sheet no file stands behind (a CSS-in-JS runtime's, the browser's). */
  unknownSheet: (sheet: string) => `Can't trace ${sheet} to a file.`,
  /** An animation or transition holds the value now. */
  animated: (property: string) =>
    `An animation holds its ${property} right now.`,
  /** A kit component that takes no class. */
  kitNoClass: (component: string) => `${component} takes no class.`,
  /** A kit component that keeps its own class beside a passed one. */
  kitJoins: (component: string, token: string) =>
    `${component} keeps its own \`${token}\` beside a class you pass.`,
  /** Two classes of one property stand side by side, unmerged: Tailwind's order picks, and it picks the old one. */
  joined: (token: string) =>
    `\`${token}\` stays beside the new class and wins by Tailwind's order.`,
  /** The page drew the change and the element didn't move: something beats it. */
  beaten: (by: string) => `${by} overrides this change.`,
  /** The span a keep writes changed since the element was chosen. */
  changed: (at: string) => `${at} changed. Choose the element again.`,
  /** The file kept changing under the write (Save's words). */
  keptChanging: (file: string) => `Save failed. ${file} kept changing.`,
  /** A keep named a value that is none of the property's steps. */
  offStep: (step: string, property: string) =>
    `\`${step}\` isn't one of ${property}'s steps.`,
  /** A style on the element would hold one value at every width, where the element has others. */
  widths: "Value varies by width. A style here applies at all widths.",
  /** A box shorthand set by one expression: its sides can't be told apart. */
  shorthandValue: (code: string, at: string) =>
    `${at} sets every side at once with \`${code}\`.`,
  /** Only the page's reset sets it (`*, ::before, ::after`), which sets every element's. */
  reset: (property: string, selector: string) =>
    `Only the page's reset (\`${selector.replace(SPACES, " ")}\`) sets ${property}. Editing it changes every element.`,
  /** Nothing sets it; the browser's initial value stands. */
  noSetter: (property: string) =>
    `Nothing sets its ${property}; it's the browser's default.`,
  /** No class of the project's Tailwind writes the property from that step. */
  noUtility: (property: string, step: string) =>
    `This project's Tailwind has no class for ${property} at ${step}.`,
  /** A file the trace reached didn't parse. */
  unreadable: (file: string, why: string) => `Couldn't read ${file}: ${why}`,
  /** A file outside the project. */
  outside: (file: string) => `${file} is outside this project.`,
  /** Sass, Less or Stylus: not written yet (tsk-618, Out of scope). */
  preprocessor: (file: string) =>
    `${file} is Sass or Less. Can't write it yet.`,
  /** A file kind Tune doesn't read. */
  unsupported: (file: string) => `Can't read files like ${file} yet.`,
  /** The rule the page named isn't in the file its sheet names. */
  noRule: (selector: string, file: string) =>
    `\`${selector}\` isn't in ${file}.`,
  /** One use of a component whose call site can't be found. */
  noCallSite: (component: string) =>
    `Can't find this use of ${component} in its file.`,
  /** The project's Tailwind didn't load. */
  noTailwind: "This project's Tailwind didn't load.",
  /** A style for one use where only the agent can write one (outside Svelte). */
  styleByAgent: "The agent writes a style for one use.",
  /** The element's tag isn't where its source line says (the file moved under it). */
  noElement: (at: string) => `No element starts at ${at}.`,

  /** A source in a branch: it applies only while its condition holds. */
  whileHolds: (condition: string) => `Only while \`${condition}\`.`,

  /** The pin the agent gets in place of a write Tune can't make: where, what, from → to, and why. */
  pin: (at: string, property: string, from: string, to: string, why: string) =>
    `Set ${property} on the element at ${at} from ${from} to ${to}. Tune couldn't write it: ${why}`,
} as const;
