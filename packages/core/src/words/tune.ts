/**
 * Tune's words (core stage-tune.ts): why a scope can't be written, each a
 * sentence naming what blocks it, which the design graph's Controls face
 * shows on the sunk value beside the other scope or Ask the agent; the
 * note a source carries; and the pin the agent gets when the person asks
 * it instead. A place is `file:line`; a class or value of the project's own
 * is set in backticks.
 */

import type { TuneUnread } from "../stage-tune";

const SPACES = /\s+/gu;
const FULL_STOP = /\.$/u;

/** The server template engines PortBay ships a stamper for: Django's templates, Rails' ERB, Laravel's Blade. */
export const TUNE_STAMPER_ENGINES = ["django", "rails", "laravel"] as const;
export type TuneStamperEngine = (typeof TUNE_STAMPER_ENGINES)[number];
/** How much of a class, a selector or a value a reason quotes before it is cut: what one line of the panel holds. */
const CODE_LONGEST = 72;

/** Text on one line: a value a stylesheet writes over several reads as one. */
const oneLine = (text: string): string => text.replace(SPACES, " ").trim();

/** Code of the project's own as a reason quotes it: in backticks, on one line, cut short where it is long. */
const quoted = (text: string): string => {
  const line = oneLine(text);
  return `\`${line.length > CODE_LONGEST ? `${line.slice(0, CODE_LONGEST - 1).trimEnd()}…` : line}\``;
};

/** Rules or classes of the project's own as a reason names them: the first quoted, a second too, more than that counted. */
const firstOf = ([first = "", second, ...more]: readonly string[]): string => {
  const others =
    more.length > 0 ? `${more.length + 1} more` : second && quoted(second);
  return `${quoted(first)}${others ? ` and ${others}` : ""}`;
};
const otherElements = (count: number): string =>
  `${count} other ${count === 1 ? "element" : "elements"}`;
/** Where a reason holds: on others than the chosen element, or on that one, which goes unsaid. */
const onOthers = (count: number): string =>
  count === 0 ? "" : ` on ${otherElements(count)}`;

export const tuneWords = {
  /** The class is built by code the trace can't follow (a template with parts, data, a spread). */
  computed: (built: string, at: string) =>
    `${at} builds this class in code (${quoted(built)}).`,
  /** A server's template fills the class in (`{% if active %}`, `{{ tone }}`): what the page carries is the template's to say. */
  templateFills: (construct: string) =>
    `the template sets this class (${quoted(construct)})`,
  /** A template's syntax stands among a tag's attributes (`{% if a %}class="x"{% endif %}`, Blade's `@class`): which class the tag has is the template's to say. */
  templateAttributes: (construct: string) =>
    `the template writes this tag's attributes (${quoted(construct)})`,
  /** The class passes through a function that puts classes together, whose code doesn't show whether it merges them (a later class of a group drops an earlier one) or only joins them: which class wins there is the page's to say. */
  mergeUnproven: (fn: string) =>
    `can't tell whether ${quoted(fn)} merges classes`,
  /** The class comes from somewhere the trace can't read, said with why (a Vue root's class passed in at a use site the page can't name). */
  stopped: (at: string, why: string) =>
    `${at}: ${why.charAt(0).toUpperCase()}${oneLine(why.slice(1))}.`,
  /** The element's inline style is built by code (`:style="{ … }"`, `style={{ … }}`): only a style written as text is written. */
  styleComputed: (built: string, at: string) =>
    `${at} sets this style in code (${quoted(built)}).`,
  /** An element a library draws inside a project component's own render (Base UI's `useRender`): its class is written in that component, which no tag of the project's draws. */
  drawnInRender: (component: string) =>
    `a library renders this inside \`${component}\``,
  /** A component given the element to draw (`asChild`, `render`), whose code doesn't show what classes it puts on it. */
  mayClass: (component: string | null) =>
    `${component ? quoted(component) : "the component rendering this element"} may add classes to it`,
  /** An Astro component's class read off its props: given at a use site, which Astro renders on the server and the page never names. */
  fromAstroProps:
    "the class comes from the props this component is given (`Astro.props`)",
  /** An object key that is a variable's own name (`{ active }`). */
  shorthandKey: (name: string, at: string) =>
    `${at} takes the class name from the variable ${quoted(name)}.`,
  /** The element's class isn't written in any file the trace reached. */
  notFound: (name: string, at: string) =>
    `${quoted(name)} isn't in ${at} or anything it reads.`,
  /** An element a package draws, named by the component the project uses and the package (`TabsList (@base-ui/react)`), never by the package's file on disk. */
  library: (component: string | null, pkg: string) =>
    component && component !== pkg ? `${component} (${pkg})` : pkg,
  /** No place of the project's names the element (a library component draws it, or a script does), only the nearest element around it that one does: what draws it, and that place. */
  drawnBy: (library: string | null, at: string | null) => {
    if (at === null) {
      return library
        ? `${quoted(library)} renders this element.`
        : "Code outside this project renders this element.";
    }
    return library
      ? `${quoted(library)} renders this element, inside ${at}.`
      : `Code outside this project renders this element, inside ${at}.`;
  },
  /** This element carries no source line (drawn by a script, or a library root that lost its stamp): only a rule in a stylesheet can be written for it. */
  noLine: "This element has no source line.",
  /** A page still as its server sent it: its components, which name each element's line, haven't taken it over yet. */
  lineDue: "This page has no source lines until it finishes loading.",
  /** The preview's server runs with no stamp (agent preview-stamp.ts), so no element it draws names its line: `why`, one of {@link tuneUnstampedWords}. */
  unstamped: (why: string) =>
    `This preview has no source lines, because ${why}.`,
  /** The page's cascade read can't name what sets the value (a browser style, a rule it can't copy, a script that strips Tune's mark). */
  unseen: "Can't read what sets this value.",
  /** The change would stand where Tune can't prove it wins (a class whose rule has a shape of its own). */
  unproven: "Can't tell whether this change overrides the current styles.",
  /** A class whose place in the stylesheet can't be told against `over`, the rule that gives the value: on the chosen element (`others` 0), or on others the change lands on. */
  mayBeBeaten: (over: readonly string[], others: number) =>
    `Can't tell whether this change overrides ${firstOf(over)}${onOthers(others)}.`,
  /** The same, where Tailwind prints some of the property's steps before `over` and others after it. */
  losesAtSteps: (over: readonly string[], others: number) =>
    `For some values on the scale, ${firstOf(over)} ${over.length === 1 ? "overrides" : "override"} this change${onOthers(others)}.`,
  /** The change is written for other widths than the one drawn now. */
  outOfBand: "This change doesn't apply at this width.",
  /** Its rule is in a sheet of another origin, which a page can't read. */
  crossOrigin: (sheet: string) => `This page can't read ${sheet}.`,
  /** Its rule is in a sheet no file stands behind (a CSS-in-JS runtime's, the browser's). */
  unknownSheet: (sheet: string) => `Can't trace ${sheet} to a file.`,
  /** An animation or transition holds the value now. */
  animated: (property: string) =>
    `An animation holds its ${property} right now.`,
  /** The page's own code sets the element's style back each time the change is drawn on it. */
  undoneByPage: "A script on this page overwrites this change.",
  /** A component whose use site's class goes to another element than this one (a kit's `<Input>` gives it to the box round the field), or may. */
  classStrays: (component: string, tag: string, elsewhere: boolean) =>
    elsewhere
      ? `${quoted(component)} doesn't apply passed classes to this <${tag}>.`
      : `Can't tell whether ${quoted(component)} applies passed classes to this <${tag}>.`,
  /** A kit component that takes no class. */
  kitNoClass: (component: string) => `${component} takes no class.`,
  /** A kit component that keeps its own class beside a passed one. */
  kitJoins: (component: string, token: string) =>
    `${component} keeps its own ${quoted(token)} beside a class you pass.`,
  /** Remove, of the last class a use passes to a component that gives its own where it is passed none (`className || "px-4"`). */
  sparesOwn: (component: string) =>
    `${component} applies a default class when none is passed.`,
  /** The function that puts the element's classes together drops a class added here for one after it. */
  keptOver: (token: string) =>
    `${quoted(token)} comes after this change and replaces it.`,
  /** The same, on other elements the change lands on. */
  keptOverOthers: (over: readonly string[], count: number) =>
    `Once written, ${firstOf(over)} ${over.length === 1 ? "replaces" : "replace"} this change${onOthers(count)}.`,
  /** Two classes of one property stand side by side, unmerged: Tailwind's order picks, and it picks the old one. */
  joined: (token: string) =>
    `${quoted(token)} stays beside the new class and overrides it by Tailwind's order.`,
  /** A rule or a style that wins over the change on the element, by its name. */
  beaten: (by: string) => `${quoted(by)} overrides this change.`,
  /** What the change writes, measured or drawn, leaves the element's value as it was, and no rule is known to win over it. */
  unmoved: (property: string) => `This change leaves ${property} unchanged.`,
  /** Elements a write moves that WebKit can't be read on without restyling their whole subtrees, past what one read of Tune's may stall the page for (a listener the page added after it styled them). */
  unmarkedHere: (count: number) =>
    `Can't check ${count} ${count === 1 ? "element" : "elements"} this changes without stalling the page.`,
  /** Elements a Remove takes the class off whose fallback the page can't tell: they carry other classes than the chosen one of those the class hides, or fall to a value the page can't read. */
  fallsUntold: (count: number) =>
    `Can't tell what ${count} ${count === 1 ? "element" : "elements"} this changes would show instead.`,
  /** Elements at a written class list's places, of whose classes the page can't tell whether they come from it; `one` of them, by where it is used. */
  takesUntold: (count: number, one: string | null) => {
    const named = (before: string) =>
      one === null ? "" : ` (${before}${one})`;
    return count === 1
      ? `Can't tell whether another element gets this change${named("")}.`
      : `Can't tell whether ${count} other elements get this change${named("including ")}.`;
  },
  /** A class written under a width that would win on other elements where the one it stands beside sets nothing (a merge dropped it for theirs): `over`, what sets the property there. */
  overridesOwn: (over: readonly string[], count: number) =>
    over.length === 0
      ? `Once written, this also changes ${otherElements(count)}.`
      : `Once written, this overrides ${firstOf(over)}${onOthers(count)}.`,
  /** A write that gives a class its style, on elements that carry it and show none of it: Tailwind reads it nowhere until then. */
  wakes: (token: string, count: number) =>
    `${quoted(token)} has no styles yet. Once written, this also styles ${count} ${count === 1 ? "element" : "elements"}.`,
  /** The same of a class no element of the page carries, `at` where the source gives it. */
  wakesAt: (token: string, at: string) =>
    `${quoted(token)} at ${at} has no styles yet. Once written, this styles it too.`,
  /** A class a write puts where Tailwind doesn't read it, so it would have no style. */
  unread: (token: string) =>
    `Tailwind doesn't scan where this writes ${quoted(token)}, so it won't be styled.`,
  /** A class write that would move the element at widths it isn't for: `by`, the class of its list that has it do so. */
  movesWidths: (by: string | null) =>
    by === null
      ? "Once written, this also changes other widths."
      : `Once written, this also changes other widths because of ${quoted(by)}.`,
  /** The same of a use the source shows, drawn on this page or not: `over` null where the class it gives can't be read, `sure` false where the source leaves open whether the two meet there (a condition, an option its use doesn't say). */
  overridesAt: (over: string | null, at: string, sure: boolean) => {
    if (over === null) {
      return `Can't tell whether this overrides a class given at ${at}.`;
    }
    return `Once written, this ${sure ? "overrides" : "may override"} ${quoted(over)} at ${at}.`;
  },
  /** A write in an `@utility`'s body that moves it past another class of elements it is on, which then show that one's value, or the utility's in its place. */
  turnsOrder: (by: string, over: string, count: number) =>
    `Once written, ${quoted(by)} overrides ${quoted(over)} on ${count} ${count === 1 ? "element" : "elements"}.`,
  /** The class's rule stands under a container query whose answer here Tune can't tell (a container at its breakpoint, a unit or a query it doesn't read). */
  containerUndecided:
    "Can't tell if this class's container query applies here.",
  /** The class or rule gives this side one value whatever its step (`space-y-4` gives a child's top margin none). */
  fixedSide: (by: string, value: string) =>
    `${by ? quoted(by) : "Its rule"} locks this to ${value}.`,
  /** The element carries a class its line's class doesn't give: code sets its classes, and a class added on the line wouldn't stay. */
  classedByCode: (token: string, at: string) =>
    `Code sets ${quoted(token)} on this element, not ${at}, so editing ${at} won't stick.`,
  /** A rule a change is drawn over, gone from the page's sheets since the element was chosen, or standing there more than once. */
  ruleStrayed: (selector: string) =>
    `${quoted(selector)} changed. Choose the element again.`,
  /** The span a keep writes changed since the element was read: the write is refused, and the agent handed the change. */
  changed: (at: string) => `${at} changed before this was kept.`,
  /** What a waiting change is of, edited in its file since the person set it: theirs would write over the edit. */
  editedSince: (at: string) => `${at} changed after you set this.`,
  /** The file kept changing under the write (Save's words). */
  keptChanging: (file: string) => `Save failed. ${file} kept changing.`,
  /** A change written over several lines, in a file that takes one-line changes only (a script, a template). */
  oneLine: (file: string) =>
    `${file} only allows single-line edits, and this spans multiple lines.`,
  /** The text a step writes doesn't give the step (a class that reads another token). */
  notTheStep: (written: string, step: string) =>
    `${quoted(written)} doesn't set ${quoted(step)}.`,
  /** No step's class gives its step, where each is the class that sets the value with the step in it. */
  noStepLike: (set: string, property: string) =>
    `No class like ${quoted(set)} sets a value on the ${property} scale.`,
  /** A value typed by hand that the property doesn't take. */
  notAValue: (value: string, property: string) => {
    if (property.endsWith("color")) {
      return `${quoted(value)} isn't a colour.`;
    }
    return property === "box-shadow"
      ? `${quoted(value)} isn't a valid box-shadow.`
      : `${quoted(value)} isn't a ${property} value.`;
  },
  /** Tailwind makes no class for the widths under a breakpoint: v3 with breakpoints of mixed units, or older. */
  noWidthClass: (variant: string) =>
    `This Tailwind setup doesn't generate ${quoted(variant)} classes.`,
  /** A value typed by hand whose class Tailwind doesn't make. */
  noClass: (written: string) => `Tailwind has no ${quoted(written)} class.`,
  /** A keep named a value that is none of the property's steps. */
  offStep: (step: string, property: string) =>
    `${quoted(step)} isn't on the ${property} scale.`,
  /** A `style:` directive a write would add, which the tag holds already: Svelte takes each once. */
  directiveTwice: (name: string, at: string) =>
    `${at} already sets ${quoted(`style:${name}`)}.`,
  /** A style on the element would hold one value at every width, where the element has others. */
  widths: "Value varies by width. A style here applies at all widths.",
  /** A keep that would move a longhand the change wasn't offered for: refused, its file untouched. */
  movesBeside: (code: string, longhands: string[]) =>
    `Writing this into ${quoted(code)} would also change ${longhands.join(", ")}.`,
  /** A keep whose write lands in a value Tune can't read part by part. */
  unreadValue: (code: string) =>
    `Can't tell which part of ${quoted(code)} this is.`,
  /** Only the page's reset sets it (`*, ::before, ::after`, a normalize sheet's `h1`), which sets every element it matches. */
  reset: (property: string, selector: string) =>
    `Only the page's reset (${quoted(selector)}) sets ${property}. Editing it changes every element it matches.`,
  /** Nothing sets it, so what every use shares has no value of it to change: the browser's initial one stands. */
  noSetter: (property: string) =>
    `Nothing sets its ${property}, so there's no shared value to change.`,
  /** No class of the project's Tailwind writes the property from that step. */
  noUtility: (property: string, step: string) =>
    `This project's Tailwind has no class for ${property} at ${step}.`,
  /** Sides one setter gives the element that Tailwind writes with no class of their own (the right, bottom and left of a margin whose top another class sets). */
  noSides: (property: string) =>
    `Tailwind has no single class for these sides of ${property}.`,
  /** A property whose scale has no step: the project's theme names no token for it (a default Tailwind's spacing is one multiplier, \`--spacing\`). */
  noScale: (property: string) =>
    `This project's theme has no ${property} scale.`,
  /** Why an element can't be read: the page writes its stylesheets again and again. */
  stylesMove: "the page's styles keep changing",
  /** Why an element can't be read: the page takes it out and draws it again, again and again. */
  drawnAgain: "the page keeps re-rendering it",
  /** A file the trace reached didn't parse, or an element the page couldn't read. */
  unreadable: (file: string, why: string) =>
    `Couldn't read ${file}: ${oneLine(why)}`,
  /** A file outside the project. */
  outside: (file: string) => `${file} is outside this project.`,
  /** Sass, Less or Stylus: not written yet (tsk-618, Out of scope). */
  preprocessor: (file: string) =>
    `${file} is Sass or Less. Can't write it yet.`,
  /** A file in an encoding that isn't UTF-8 (a page in windows-1256). */
  encoding: (file: string) => `${file} isn't in UTF-8. Can't write it yet.`,
  /** A file the project generates (Tailwind's CLI output; a head saying "Generated … Do not edit" or `@generated`): its generator, where its head names one, prints it again from its source, so a write there is lost. */
  built: (by: string | null, file: string, from: string | null) =>
    `${by ?? "A generator"} builds ${file}${from === null ? "" : ` from ${from}`}, so a write there would be lost.`,
  /** Tailwind, as the generator of its CLI's output. */
  tailwind: "Tailwind",
  /** What Tailwind's CLI builds its stylesheet from. */
  projectSources: "the project's sources",
  /** A source a generated file copies its value from: the page shows a write there once the generator prints the file again. */
  rebuild: (by: string | null, file: string) =>
    by === null
      ? `Shows once ${file} is built again.`
      : `Shows once ${by} builds ${file} again.`,
  /** The agent asked, in the keep that wrote the source, to run the generator that builds the file the page reads the value from. */
  rebuildAsk: (by: string | null, built: string, files: readonly string[]) =>
    `${by ? `Run ${by}` : `Rebuild ${built}`}: Tune wrote ${files.join(", ")}, which ${built} is built from, and the page reads the value from ${built}.`,
  /** A file kind Tune doesn't read. */
  unsupported: (file: string) => `Can't read files like ${file} yet.`,
  /** The rule the page named isn't in the file its sheet names. */
  noRule: (selector: string, file: string) =>
    `${quoted(selector)} isn't in ${file}.`,
  /** A CSS Module's class, served under a name its bundler made that leads back to none the file writes. */
  moduleUntold: (selector: string, file: string) =>
    `Can't match ${quoted(selector)} to a class in ${file}.`,
  /** The rule the page named sets the value by a class it applies (`body { @apply text-tx; }`), which Tune doesn't write. */
  appliedRule: (selector: string, name: string, at: string) =>
    `${quoted(selector)} sets it with ${quoted(`@apply ${name}`)} at ${at}.`,
  /** A rule the page serves from a bundler's chunk that no stylesheet of the project writes. */
  notInProject: (selector: string) =>
    `${quoted(selector)} isn't in any of the project's stylesheets or CSS Modules.`,
  /** A rule written the same in several of the project's stylesheets: which the page serves isn't known. */
  severalRules: (selector: string, count: number) =>
    `${quoted(selector)} is in ${count} stylesheets, and the page doesn't say which it uses.`,
  /** A class that comes from where a Vue component is used, by one of several tags alike, or one the file writes no more. */
  useUntold: (component: string, file: string) =>
    `Its class comes from a <${component}> in ${file}, and Vue doesn't say which.`,
  /** One use of a component whose call site can't be found. */
  noCallSite: (component: string) =>
    `Can't find this use of ${component} in its file.`,
  /** The project's Tailwind didn't load. */
  noTailwind: "This project's Tailwind didn't load.",
  /** A style for one use where only the agent can write one (outside Svelte). */
  styleByAgent: "The agent writes a style for one use.",
  /** A write to put back whose record can't be read. */
  /** A class whose Tailwind print gives a property values the page serves none of. */
  unserved: (token: string, property: string, served: string) =>
    `The page has ${quoted(`${property}: ${served}`)} for ${quoted(token)}, which differs from Tailwind's output.`,
  /** This line where a parent's class sets the value and that class is written beyond the parent's tag. */
  bearerShared: (tag: string, place: string) =>
    `The <${tag}> at ${place} sets this with a shared class. Switch to Every use.`,
  /** Why no count of what a change moves is said: it is written on a variable, or on an element above. */
  uncountedReaders: (name: string) =>
    `Not counted: every element reading ${quoted(name)} changes.`,
  uncountedInside: (tag: string) =>
    `Not counted: every element inheriting this from the <${tag}> changes.`,
  /** The same, of a class whose own variables others inside read. */
  uncountedFed: "Not counted: inner elements read a variable this sets.",
  /** The same, of one whose drawing had the browser place a layer another way, with that place's margins: which it takes once kept follows what it tried before. */
  uncountedPlaced: "Not counted: the browser may reposition a popover.",
  /** The same, of one that may move an element the page can't tell. */
  uncountedUntold: "Not counted: can't identify every element this changes.",
  /** The same, of a change that isn't drawn, or whose elements can't be read: `why`, as it is said on its own. */
  uncountedAs: (why: string) => `Not counted: ${why}`,
  /** Why a change isn't drawn while the element's page or frame is away, looked for as it loads again. */
  awayNow: "This element isn't on the page right now.",
  /** An element with no tag of its own in the project's files (a page's script made it), placed by the nearest one above it that has. */
  notWrittenThere: (tag: string, place: string, opened: string) =>
    `This <${tag}> isn't in the project's files; ${place} is the <${opened}> containing it.`,
  /** A place read off React's fibers in a file edited since the page loaded: the fiber may keep the old code's place. */
  placeOld: (file: string) =>
    `${file} changed since the page loaded, so this element's source line may be stale. Reload to tune it.`,
  /** An element React kept through an update of its component's code and names no line for since. */
  lineOld: (tag: string) =>
    `The code for this <${tag}> changed since the page loaded, so its source line is unknown. Reload to tune it.`,
  /** An element React made past the most it keeps a line for in a second, which nothing else says the place of. */
  lineUnkept: (tag: string) =>
    `React didn't record a source line for this <${tag}>.`,
  /** The element above it whose class sets the value, React's fiber of it kept from code hot-updated since the page loaded: its place may be the old code's. */
  bearerOld: (tag: string) =>
    `The <${tag}> whose class sets this changed since the page loaded, so its source line may be stale. Reload to tune it.`,
  /** The element above it whose class sets the value, with no place in the project's files the page names. */
  bearerUnplaced: (tag: string) =>
    `The <${tag}> whose class sets this has no source line.`,
  undoUnread: "Couldn't read what to put back.",
  /** A write put back because the page didn't show it, and its offer the agent's (plan 3.5). */
  undoneWhy: (what: string) =>
    `${what} didn't show on the page, so it was put back.`,
  /** A kept write that moved longhands it wasn't offered for on the page, put back. */
  undoneMoved: (what: string, moved: readonly string[]) =>
    `${what} also changed ${moved.join(", ")}, so it was put back.`,
  /** One of those two that stands all the same, as something wrote over it since. */
  undoFailed: (what: string, moved: readonly string[], why: string) =>
    `${what} ${moved.length > 0 ? `also changed ${moved.join(", ")}` : "didn't show on the page"}, and couldn't be put back. ${why} Agent notified.`,
  /** Why a write can't be put back: its text in the file is another now. */
  undoChanged: (file: string) => `${file} changed since then.`,
  /** The element's tag isn't where its source line says (the file moved under it). */
  noElement: (at: string) => `No element starts at ${at}.`,
  /** A chosen element whose page or frame loaded again and draws it no more: it is let go, with the steps that waited on it. */
  left: (at: string, waited: boolean) =>
    `${at} is no longer on the page.${waited ? " Its changes weren't kept." : ""}`,
  /** The same where the page loaded again knows nothing of the element, its place either. */
  leftUnknown: "The page reloaded, and changes not kept were lost.",

  /** Remove, where nothing on the element sets the value. */
  removeUnset: (property: string) =>
    `Nothing on this element sets its ${property}.`,
  /** Remove, where the value comes down from an ancestor. */
  removeInherited: (property: string, from: string) =>
    `Its ${property} comes from ${from}. Remove it there.`,
  /** Remove on This line, where the class is written in a place other lines read too. */
  removeShared: (written: string, at: string) =>
    `${quoted(written)} is set at ${at}, which other lines read too.`,
  /** Remove on This line, where a rule sets the value on every element it matches. */
  removeRule: (selector: string, at: string) =>
    `${quoted(selector)} at ${at} sets it on every element it matches.`,
  /** Remove, where the declaration sets more than this property (`font`, `background`, `border`). */
  removeShorthand: (written: string, at: string) =>
    `${at} sets more than this with ${quoted(written)}.`,
  /** A keep that takes some sides off a class or declaration that can't be split so. */
  removeApart: (written: string, sides: string) =>
    `Can't take only ${sides} off ${quoted(written)}.`,
  /** A removal that takes away everything an `@utility` holds. */
  removeEmpties: (utility: string) =>
    `${quoted(utility)} would be left empty, which Tailwind refuses.`,
  /** A keep whose removal touches a line another change of the same keep writes. */
  removeClash: (at: string) =>
    `${at} gets another change in this keep. Keep one at a time.`,
  /** A keep whose classes, once written together, wouldn't give what each change was drawn with at every width: refused, its file untouched. */
  givesOther: (made: string) =>
    `${quoted(made)} wouldn't match these changes at every width.`,
  /** The pin the agent gets in place of a removal Tune can't make. */
  removePin: (at: string, property: string, from: string, why: string) =>
    `Remove ${property} from the element at ${at} (${oneLine(from)}). Tune couldn't: ${oneLine(why)}`,
  /** A kept change as the session reads of it: a step written, or sides taken away. */
  wrote: (wrote: {
    from: string;
    property: string;
    removed?: boolean;
    sides: string[];
    to: string;
  }) => {
    const sides = wrote.sides.includes("all")
      ? ""
      : ` (${wrote.sides.join(", ")})`;
    if (wrote.removed) {
      const left = wrote.to ? ` → \`${wrote.to}\`` : "";
      return `Removed ${wrote.property}${sides}: \`${wrote.from}\`${left}`;
    }
    return `Tuned ${wrote.property}${sides}: ${wrote.from} → ${wrote.to}`;
  },

  /** The grips on the chosen element, each named to a reader. */
  grips: {
    across: "Padding left and right",
    down: "Padding top and bottom",
    corner: "Corner radius",
    gap: "Gap",
    margin: "Margin",
  },
  /** A grip as a reader hears it: its name and the step it stands on. */
  grip: (name: string, step: string) => (step ? `${name}, ${step}` : name),

  /** A `places` offer: why Tune can't pick among the places the value could come from. */
  placesWhy: (count: number, conditions: string[]) =>
    conditions.length > 0
      ? `Set in ${count} places; which one applies depends on ${conditions.map((one) => `\`${one}\``).join(" and ")}.`
      : `Set in ${count} places; can't tell which one applies.`,
  /** An element of a server's page whose class is written alike at several places of the project's templates, which the page doesn't tell apart (core stage-tune `TUNE_PLACES_ATTRIBUTE`). */
  writtenAlike: (written: string, count: number) =>
    `${quoted(written)} appears in ${count} places, and the page doesn't say which rendered this element.`,
  /** The brief's line naming every place such an element may be written at. */
  writtenAlikeAt: (places: readonly string[]) =>
    `- Appears at: ${places.join(", ")}`,
  /** Remove handed to the agent: the class or declaration sets more than the removed property. */
  setsMore: (written: string, others: string[]) =>
    `${quoted(written)} also sets ${others.join(", ")}.`,
  /** Remove, where the class hides another of the property behind the merge that dropped it, and the page can't say whether that one comes back. */
  bringsBack: (gone: string, back: string, at: string) =>
    `Without ${quoted(gone)}, ${quoted(back)} at ${at} may apply again.`,
  /** This line, where an object the tag spreads can give it a class of its own in place of one written there. */
  replaced: (spread: string, at: string) =>
    `${quoted(spread)} at ${at} can replace a class written there.`,
  /** A border or an outline whose line style (`style`, its property) is none draws no width. */
  noLineStyle: (style: string) =>
    `Its ${style} is none, so a width change won't show.`,
  /** The file as the change would leave it doesn't parse, its stylesheet no longer builds, or it reads as other than the change means. */
  breaks: (file: string, why: string) =>
    `This change breaks ${file}: ${oneLine(why)}`,
  /** Why it does, where its parser reads something else there: a class or a declaration it was to leave, one it was not, or what stands beside it. */
  notReadAs: (text: string) => `${quoted(text)} wouldn't be read.`,
  readsAsMore: (text: string) => `it would also write ${quoted(text)}.`,
  readsRound: "the surrounding code would parse differently.",
  /** A place a use site passes in (a `class` at the component's use): what it is, beside where. */
  passedIn: "passed in",
  /** The condition a variant option applies under: `size: small`. */
  variantIs: (group: string, option: string) => `${group}: ${option}`,
  /** The condition a conditional's other branch applies under. */
  notWhile: (test: string) => `not ${test}`,
  /** The condition one element of a list a template draws one element per item of applies under: its place in the list, from 1. */
  listItem: (position: number) => `item ${position} in the list`,
  /**
   * The agent's whole brief for a change Tune hands it (plan section 2):
   * the element's place and use sites, the property and sides, the value
   * now and the step wanted (`{to}`) or the removal, the scope, the winning
   * declaration, each candidate, and what is wrong (`{why}`: the offer's
   * own reason, put in as Keep hands the brief over). The sides stand as
   * `{sides}` ({@link tuneWords.briefSides}): Keep hands a field's parts
   * over as one brief naming every side moved.
   */
  brief: (brief: {
    action: "change" | "remove";
    at: string;
    candidates: string[];
    declared: string;
    property: string;
    scope: "line" | "every";
    uses: string[];
    value: string;
  }) => {
    const uses = brief.uses.map(oneLine);
    const candidates = brief.candidates.map(oneLine);
    const head =
      brief.action === "remove"
        ? `Remove ${brief.property}{sides} from the element at ${brief.at}.`
        : `Set ${brief.property}{sides} on the element at ${brief.at} to {to}.`;
    const scope =
      brief.scope === "line"
        ? "This line only: other uses keep their value."
        : "Every use where this is set.";
    return [
      head,
      `- Now: ${oneLine(brief.value)}, from ${oneLine(brief.declared)}`,
      `- Scope: ${scope}`,
      ...(uses.length > 0 ? [`- Used at: ${uses.join(", ")}`] : []),
      ...(candidates.length > 0
        ? [`- Could come from: ${candidates.join("; ")}`]
        : []),
      "- Tune didn't write it: {why}",
    ].join("\n");
  },

  /**
   * What every brief from a Django, Rails or Laravel page with no source
   * places carries (core stage-tune `TUNE_STAMPER_DATA`): PortBay's MIT
   * stamper for its templates, how it goes in as a dev-only dependency, and
   * that the person is asked first (ask_b841c028: installing it waits on
   * the person).
   */
  stamperSetup: (engine: TuneStamperEngine) => {
    const install = {
      django:
        'add `portbay-django-stamper` to the project\'s development dependencies, install it, add `"portbay_loc"` to `INSTALLED_APPS` (it stamps only while `DEBUG` is on) and restart the server',
      rails:
        'add `gem "portbay-erb-stamper", group: :development` to the Gemfile, run `bundle install` and restart the server (it stamps `.html.erb` templates in development only)',
      laravel:
        "run `composer require --dev portbay/blade-stamper` (Laravel registers it itself), `php artisan view:clear`, and restart the server",
    }[engine];
    return `- Source lines: this project's templates have none, so Tune finds an element only where its class is written once. PortBay's MIT stamper adds source lines to every element. Ask the person before installing it; if they agree, ${install}.`;
  },

  /** The sides a brief names in its `{sides}`: none where the whole property moves. */
  briefSides: (sides: readonly string[]) =>
    sides.length === 0 || sides.includes("all") ? "" : ` (${sides.join(", ")})`,

  /** The pin the agent gets in place of a write Tune can't make: where, what, from → to, and why. */
  pin: (at: string, property: string, from: string, to: string, why: string) =>
    `Set ${property} on the element at ${at} from ${oneLine(from)} to ${to}. Tune couldn't write it: ${oneLine(why)}`,
} as const;

/**
 * Why a preview's server runs with no stamp (agent preview-start.ts), each
 * as the end of {@link tuneWords.unstamped}. The agent that made the
 * preview reads the longer account (words/preview-start.ts).
 */
export const tuneUnstampedWords = {
  nextWithoutHook: (major: number) =>
    `Next ${major} can't add them; Next 15 and later can`,
  moreThanServer: (command: string) =>
    `${quoted(command)} may run more than the dev server`,
  lifecycle: (script: string, others: string) =>
    `running ${quoted(script)} also runs ${others}`,
  noScript: (script: string, manifest: string) =>
    `${manifest} has no ${quoted(script)} script`,
  elsewhere: (command: string) => `${quoted(command)} runs in another package`,
  noCommand: "no start command is set",
  notInstalled: (bin: string) =>
    `${quoted(bin)} isn't installed in this project`,
  notDev: (command: string) => `${quoted(command)} isn't a dev server command`,
  option: (toolchain: string, option: string) =>
    `its command sets ${toolchain}'s ${quoted(option)}, which isn't supported here`,
  argument: (toolchain: string, argument: string) =>
    `its command gives ${toolchain} ${quoted(argument)}, which isn't supported here`,
  tooDeep: "its scripts are nested too deeply",
  version: (toolchain: string, read: string, installed: string) =>
    `${toolchain} ${installed} isn't supported (requires ${read})`,
  noRuntime: "this machine has neither node nor bun",
  unread: (why: string) =>
    `its command couldn't be read (${oneLine(why).replace(FULL_STOP, "")})`,
} as const;

/**
 * Tune's Controls face on a design graph or beside a preview (dashboard
 * graph/tune/): the element's head and its scope switch, the three
 * sections and their fields, a value the scope can't write, and the foot
 * that keeps every change waiting.
 */
export const tuneFaceWords = {
  /** Nothing chosen yet, by the pointer that will choose: a mouse clicks… */
  emptyClick: "Click anything to tune it.",
  /** …and a finger taps. */
  emptyTap: "Tap anything to tune it.",
  /** In their place while the design's stage starts, which Tune reads and writes its code by. */
  starting: "Starting Tune…",
  /** And where it didn't, over Try again. */
  notStarted: "Tune didn't start.",
  /** The page reads the element a click chose, to a reader. */
  reading: (name: string) => `Reading ${name}`,
  /** The head's steps: out to the chosen element's parent, and back in toward where the click landed. */
  selectParent: "Select parent",
  selectChild: "Select child",
  /** The switch of what a change moves, to a reader. */
  scope: "What this changes",
  thisLine: "This line",
  /** This line, with how many elements the waiting changes move in the element's frame. */
  thisLineCount: (count: number) =>
    `This line, ${count} ${count === 1 ? "element" : "elements"}`,
  /** Beside This line: how many elements of this page the waiting changes move. */
  thisLineHere: (count: number) => `${count} here`,
  everyUse: "Every use",
  /** Every use, with how many files use what the waiting changes write. */
  everyUseCount: (files: number) =>
    `Every use, ${files} ${files === 1 ? "file" : "files"}`,
  /** Beside Every use: how many files use what the waiting changes write. */
  everyUseFiles: (files: number) =>
    `${files} ${files === 1 ? "file" : "files"}`,
  /** The files beyond the drawing Every use moves: the first few by name. */
  beyond: (names: string[], rest: number) =>
    rest > 0 ? `Also ${names.join(", ")} +${rest}` : `Also ${names.join(", ")}`,
  sections: { spacing: "Spacing", shape: "Shape", text: "Text" },
  rows: {
    padding: "Padding",
    margin: "Margin",
    gap: "Gap",
    radius: "Radius",
    size: "Size",
    colour: "Colour",
    text: "Text",
    fill: "Fill",
    border: "Border",
    outline: "Outline",
    shadow: "Shadow",
  },
  /** Each field's name, to a reader. */
  fields: {
    paddingX: "Padding left and right",
    paddingY: "Padding top and bottom",
    margin: "Margin",
    gap: "Gap",
    radius: "Corner radius",
    size: "Font size",
    colour: "Text colour",
    fill: "Background colour",
    borderWidth: "Border width",
    borderColor: "Border colour",
    outlineWidth: "Outline width",
    outlineColor: "Outline colour",
    shadow: "Shadow",
  },
  /** A row's two fields, where a line under it is about one of them: a border's and an outline's. */
  strokeParts: { width: "Width", colour: "Colour" },
  /** A line about one field among several it stands with: the field, then what it says. */
  about: (field: string, line: string) => `${field}. ${line}`,
  /** Each property as the face names it, for a line about its change. */
  properties: {
    padding: "Padding",
    margin: "Margin",
    gap: "Gap",
    radius: "Corner radius",
    "font-size": "Font size",
    color: "Text colour",
    "background-color": "Background colour",
    "border-width": "Border width",
    "border-color": "Border colour",
    "outline-width": "Outline width",
    "outline-color": "Outline colour",
    "box-shadow": "Shadow",
  } as Record<string, string>,
  /** A value by its name and what it comes to (`space-3 (12px)`); the value alone where nothing names it. */
  named: (name: string, value: string) =>
    name && value ? `${name} (${value})` : name || value,
  /** A value whose sides differ, each group of sides after its own: `0px top; 16px right, bottom, left`. */
  apart: (groups: readonly { sides: readonly string[]; value: string }[]) =>
    groups
      .map(
        ({ sides, value }) =>
          `${value} ${sides.map((side) => side.toLowerCase()).join(", ")}`
      )
      .join("; "),
  /** What Reset goes back to for a value off the steps: what sets it, then the value; the value alone where nothing sets it. */
  setTo: (by: string, value: string) => (by ? `${by}, ${value}` : value),
  /** A value written off the design system's steps, to a reader. */
  offStep: (code: string) => `${code}, not a design token`,
  /** Two places set the value: which one a change writes. */
  setIn: "Set in",
  /** A field's sides as a line names them. */
  sideNames: {
    top: "Top",
    right: "Right",
    bottom: "Bottom",
    left: "Left",
    row: "Between rows",
    column: "Between columns",
    "top-left": "Top left",
    "top-right": "Top right",
    "bottom-right": "Bottom right",
    "bottom-left": "Bottom left",
    all: "All",
  } satisfies Record<string, string>,
  /** What Keep does with some of a field's sides, where the others' goes otherwise: the sides, then what. */
  sidesDo: (sides: string[], what: string) =>
    `${sides.map((side, at) => (at === 0 ? side : side.toLowerCase())).join(", ")}: ${what}`,
  /** Sides Keep writes in the file, and where. */
  writtenAt: (at: string) => `written at ${at}.`,
  /** Sides the agent gets, and what is wrong. */
  toAgent: (why: string) => `goes to the agent. ${why}`,
  /** A field, or some of its sides, whose step gives what the element shows now: Keep writes nothing for it. */
  unchanged: "Unchanged.",
  /** The capsule over the chosen element: how many elements the waiting changes move in its frame. */
  moves: (count: number) => `Changes ${count} here`,
  /** Take the value off the element: its class or declaration deleted from source. */
  remove: "Remove",
  /** Remove for one side, on a band of the box. */
  removeSide: (side: string) => `Remove ${side}`,
  /** A field with a Remove waiting, where what it falls back to isn't known. */
  removed: "Removed",
  /** Remove, to a reader: what goes. */
  removeSaid: (what: string) =>
    `Remove ${what.charAt(0).toLowerCase()}${what.slice(1)}`,
  /** A value with a removal waiting: what the element falls back to, and where that comes from. */
  fallback: (value: string, from: string | null, kind: string) => {
    if (kind === "default") {
      return `${value} by default`;
    }
    return from ? `${value} from ${from}` : value;
  },
  /** Changes sent to the agent, each said with why ({@link handed}). */
  asked: (handed: readonly string[] = []) =>
    handed.length > 0 ? handed.join(" ") : "Sent to the agent.",
  /** A change waiting on the agent's edit, to a reader. */
  withAgent: "With the agent",
  /** A change not drawn yet: what else it moves is still being read. */
  checking: "Checking what else this changes.",
  /** After the agent's or a place's edit reached the page: whether this element shows it. */
  reached: (what: string) => `${what} change shows here.`,
  notReached: (what: string) => `${what} change doesn't show here.`,
  /** The foot: the changes waiting on every element. */
  changes: (count: number) => (count === 1 ? "1 change" : `${count} changes`),
  /** The widths a change covers. */
  covers: (from: number | null, to: number | null) => {
    if (from === null && to === null) {
      return "Every width";
    }
    if (from === null) {
      return `Under ${to} px`;
    }
    return to === null ? `${from} px and up` : `${from} to ${to - 1} px`;
  },
  /** A wider class of the element's that wins over the rule a change writes, inside the widths it covers. */
  beaten: (by: string, from: number) =>
    `${by} on this element overrides this from ${from} px.`,
  resetAll: "Reset all",
  keep: "Keep",
  keepCount: (count: number) => `Keep ${count}`,
  keeping: "Keeping",
  /** What a keep wrote, once the page drew it; and what of it the hub refused to write (a line a hand edit changed since the pick), each by its field and sides with why, handed to the agent instead. */
  kept: (files: string[], handed: readonly string[] = []) =>
    `Kept in ${files.join(", ")}.${handed.map((one) => ` ${one}`).join("")} Agent notified.`,
  /** A keep whose write the page shows once a generator runs: what it wrote, and what shows it (core words `rebuild`). */
  keptRebuild: (files: string[], shows: string) =>
    `Kept in ${files.join(", ")}. ${shows} Agent asked to rebuild.`,
  /** A change that goes to the agent: its field and sides, and why. */
  handed: (what: string, why: string) => `${what} sent to the agent: ${why}`,
  /** The same beside what a keep wrote ({@link kept}), whose end says the agent was told. */
  keptBeside: (what: string, why: string) => `${what}: ${why}`,
  /** A kept change that didn't show on every element it should move. */
  missed: (what: string, missed: number) =>
    `${what} didn't show on ${missed} ${missed === 1 ? "element" : "elements"}. Agent notified.`,
  /** A kept change that moved longhands it wasn't for on the page. */
  movedBeside: (what: string, moved: string[]) =>
    `${what} also changed ${moved.join(", ")}. Agent notified.`,
  /** The page's read of a keep failed. */
  unseen: "Unchecked: couldn't read the page. Agent notified.",
  /** A kept change whose check read none of its elements (core stage-tune `TuneUnread`): it stands, unchecked; the agent told where it was a write. */
  unchecked: (why: TuneUnread, notified: boolean) =>
    `${
      {
        left: "Unchecked: the element is no longer on the page.",
        width: "Unchecked at this width.",
        state: "Unchecked in this state.",
        undecided: "Unchecked: can't tell if its container query applies here.",
        anew: "Unchecked: the page reloaded.",
        late: "Unchecked: not on the page yet.",
        later: "Unchecked: changed again after keeping.",
      }[why]
    }${notified ? " Agent notified." : ""}`,
  /** The stage answered a keep in no shape Tune reads. */
  answerUnread: "Couldn't read the response.",
  /** A keep the hub couldn't make. */
  keepFailed: (why: string) => `Keep failed. ${why}`,
} as const;
