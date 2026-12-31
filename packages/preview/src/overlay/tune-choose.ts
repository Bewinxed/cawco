/**
 * What a click on the page chooses while Tune is on (core stage-tune.ts,
 * the pitch's click on a tile choosing the tile), and what a person calls
 * it: the page's tuner (tune.ts) and the design graph's whole-screen bench
 * of Tune (the dashboard's TuneScreen) choose by this one rule.
 */

import { isA } from "@cawco/core/realm";
import {
  packageOf,
  stampKey,
  TUNE_PLACES_ATTRIBUTE,
  type TuneCall,
  type TuneDrawn,
  type TuneGiven,
  type TuneMayBe,
  type TuneMoved,
  type TuneStamp,
  type TuneWrap,
} from "@cawco/core/stage-tune";
import {
  moveSvelte,
  type SvelteFrame,
  svelteLoc,
  svelteParent,
} from "@cawco/core/svelte-meta";
import { tuneWords } from "@cawco/core/words/tune";
import {
  type AskUnlined,
  reactDrew,
  reactPlaceReader,
  reactUntold,
  type Unlined,
} from "./react-place";
import { type Steps, sliced } from "./tune-slices";

/** The stage's stamp of an element's place, `<file>:<line>:<column>:<tag>`: every element one line draws carries it alike. */
export const STAMP_ATTRIBUTE = "data-insp-path";
/** A stamped element's place ({@link STAMP_ATTRIBUTE}). */
const STAMPED = /^(.*):(\d+):(\d+):([\w.$-]+)$/u;
/** A letter after a hyphen, in a prop's name as a template may write it. */
const HYPHENED = /-(\w)/gu;

/**
 * A place as a person reads it, `file:line` (the file alone where no line
 * is known), but never a package's file on disk: an element a package
 * draws stands where its nearest use in the project is (`calls`, innermost
 * first), named by the component used there and its package (core words
 * `library`), or by those alone where no use is known.
 */
export function placeWords(
  place: TuneStamp,
  calls: readonly TuneCall[]
): string {
  const pkg = packageOf(place.file);
  if (pkg === null) {
    return place.line > 0 ? `${place.file}:${place.line}` : place.file;
  }
  const use = calls.find((one) => packageOf(one.file) === null);
  const library = tuneWords.library(use?.component ?? null, pkg);
  return use ? `${placeWords(use, [])} ${library}` : library;
}

/** React elements' places read off their fibers (./react-place.ts), kept for the page's life. */
const react = reactPlaceReader();

/** Who says where the elements are written whose line the browser kept none of ({@link AskUnlined}): the host. */
export const unlinedAskedOf = (ask: AskUnlined): void => react.asking(ask);

/** An element's React places as read so far; null while they are being read, or where React didn't render it. */
const reactRead = (el: Element) => {
  const read = react.now(el);
  return read === "pending" ? null : read;
};

/** Where an element is written by its source's own word: Svelte's dev stack, else the stage's stamp. */
function writtenAt(el: Element): TuneStamp | null {
  const loc = svelteLoc(el);
  if (loc) {
    return { file: loc.file, line: loc.line, column: loc.column + 1 };
  }
  const [, file, line, column] =
    el.getAttribute(STAMP_ATTRIBUTE)?.match(STAMPED) ?? [];
  return file === undefined
    ? null
    : { file, line: Number(line), column: Number(column) };
}

/**
 * Where an element is written: Svelte's dev stack, else the stage's stamp,
 * else React's fiber as read (a run-time place, which the host confirms
 * before it is used, plan v3 §3.3).
 */
export function stampOf(el: Element): TuneStamp | null {
  const own = writtenAt(el);
  if (own) {
    return own;
  }
  const place = reactRead(el)?.own;
  return place
    ? { file: place.file, line: place.line, column: place.column }
    : vueLibraryPlace(el);
}

/**
 * The places an element may be written at where it has no one place: its
 * `class` value is written alike at each of them in a server's templates
 * (the preview proxy's {@link TUNE_PLACES_ATTRIBUTE}). Empty for any other.
 */
export function placesOf(el: Element): TuneStamp[] {
  const said = el.getAttribute(TUNE_PLACES_ATTRIBUTE);
  if (!said || writtenAt(el)) {
    return [];
  }
  let listed: unknown;
  try {
    listed = JSON.parse(said);
  } catch {
    return [];
  }
  return (Array.isArray(listed) ? listed : []).flatMap((one) => {
    const [, file, line, column] =
      (typeof one === "string" ? one.match(STAMPED) : null) ?? [];
    return file === undefined
      ? []
      : [{ file, line: Number(line), column: Number(column) }];
  });
}

/** A Vue component instance, as far as Tune reads it: its component's file (plugin-vue's `__file`, in a dev build; none for a library's) and name, the instance that renders it, and the element its render's root drew. */
interface VueInstance {
  appContext?: { app?: { version?: string } };
  parent: VueInstance | null;
  subTree?: { el?: unknown } | null;
  type?: { __file?: string; __name?: string; name?: string };
  /** What its use made of it. */
  vnode?: VueUse;
}

/** A component's use as Vue made it, anew with each render of the component that writes it. */
interface VueUse {
  /** The component whose template wrote it: null for an app's root; absent before Vue 3.2.45. */
  ctx?: VueInstance | null;
  /** The props its template works out, by name, as Vue's compiler marked them; null for none. */
  dynamicProps?: string[] | null;
  /** The compiler's marks of what else changes. */
  patchFlag?: number;
  /** The props it gives, none for an app's root mounted with none. */
  props?: Record<string, unknown> | null;
}

/** The Vue instance whose render drew `el`; undefined where Vue didn't. */
const vueInstanceOf = (el: Element): VueInstance | undefined =>
  (el as Element & { __vueParentComponent?: VueInstance }).__vueParentComponent;

/** A Vue component's name as it registers it (`RouterLink`, `NuxtLink`). */
const vueNameOf = (at: VueInstance): string | null =>
  at.type?.name ?? at.type?.__name ?? null;

/**
 * The library component a project file uses whose root `el` is (RouterLink's
 * `<a>`, NuxtLink round it): the outermost library instance `el` is the
 * root of, which a project component renders; null where `el` is no
 * library component's root, or no project file uses it.
 */
function vueLibraryRoot(el: Element): VueInstance | null {
  const at = outermostLibrary(el);
  return at && vueNameOf(at) && at.parent?.type?.__file ? at : null;
}

/** The outermost of the library instances (no `__file`) whose root `el` is, from the one whose render drew it (an inner one may be nameless: NuxtLink's RouterLink); null where `el` is no library instance's root. */
function outermostLibrary(el: Element): VueInstance | null {
  let at = vueInstanceOf(el);
  if (!(at && !at.type?.__file && at.subTree?.el === el)) {
    return null;
  }
  while (at.parent && !at.parent.type?.__file && at.parent.subTree?.el === el) {
    at = at.parent;
  }
  return at;
}

/**
 * The place of an element a Vue library component draws, named by the
 * component (its code is a prebuilt dependency's, with no line Vue keeps):
 * a library's place, so the host walks it from the tag that uses the
 * component (agent setter core `placeOf`).
 */
const vueLibraryPlace = (el: Element): TuneStamp | null => {
  const library = vueLibraryRoot(el);
  const name = library ? vueNameOf(library) : null;
  return name ? { file: `node_modules/${name}`, line: 0, column: 0 } : null;
};

/** What draws an element no place of the project's names, for the person: the Vue library component whose render drew it; null where that isn't known. */
export const drawnByOf = (el: Element): string | null => {
  const at = outermostLibrary(el) ?? vueInstanceOf(el);
  return at && !at.type?.__file ? vueNameOf(at) : null;
};

/** Whether file `a` and `b` are one, either named from the root or absolute. */
const sameFile = (a: string, b: string): boolean =>
  a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);

/** Vue's mark of a use hoisted out of its render, which gives texts alone, and of one that takes props its tag doesn't name (`v-bind="x"`, what falls through to it). */
const HOISTED = -1;
const FULL_PROPS = 16;

/** What Vue keeps among a use's props that is its own: a list's key, one its compiler gives a `v-if`'s branch, a ref. */
const VUES_OWN: ReadonlySet<string> = new Set([
  "key",
  "ref",
  "ref_for",
  "ref_key",
]);

/** Each use of a Vue component, by what it made, as the host is asked where it is written. */
const vueUses = new WeakMap<VueUse, Unlined>();

/**
 * A Vue component's use as the host is asked where it is written (core
 * stage-tune `TuneUnlined` `use`): in the file whose template wrote it,
 * which for what a slot is given isn't the component that mounts it, by
 * what it gives. The props its template works out aren't said by their
 * values, which a list's every row gives its own of. Null where no project
 * file wrote it.
 */
function vueUseOf(at: VueInstance): Unlined | null {
  const { parent, type, vnode } = at;
  const component = type?.__file ?? vueNameOf(at);
  const file = (vnode?.ctx === undefined ? parent : vnode.ctx)?.type?.__file;
  if (!(vnode && component && file)) {
    return null;
  }
  const kept = vueUses.get(vnode);
  if (kept) {
    return kept;
  }
  const { dynamicProps, patchFlag = 0 } = vnode;
  const given = Object.entries(vnode.props ?? {}).filter(
    ([name]) => !VUES_OWN.has(name)
  );
  const isTold =
    patchFlag === HOISTED ||
    (patchFlag >= 0 && Math.floor(patchFlag / FULL_PROPS) % 2 === 0);
  const fixed = given.flatMap(([name, value]) =>
    typeof value === "string" && !dynamicProps?.includes(name)
      ? [[camelised(name), value] as const]
      : []
  );
  const asked: Unlined = {
    at: null,
    calls: [],
    name: "",
    tag: null,
    use: {
      component,
      file,
      props: given.map(([name]) => camelised(name)),
      ...(isTold ? { fixed: Object.fromEntries(fixed) } : {}),
    },
  };
  vueUses.set(vnode, asked);
  return asked;
}

/** The components that draw `el` as their own root, each by its instance: innermost first. */
function rootedAt(el: Element): VueInstance[] {
  const out: VueInstance[] = [];
  for (
    let at = vueInstanceOf(el) ?? null;
    at && at.subTree?.el === el;
    at = at.parent
  ) {
    out.push(at);
  }
  return out;
}

/** The element Vue component `at` stands in with no component between: one that stood between would mount it. */
function holderOf(at: VueInstance): Element | null {
  const root = at.subTree?.el;
  const holder = isA(root, "Element") ? root.parentElement : null;
  return holder && vueInstanceOf(holder) === at.parent ? holder : null;
}

/** Vue's marks, in development, round what a `<Teleport>` leaves where it is written, and at what it puts elsewhere: the first since Vue 3.0, the last since 3.4.32. */
const LEFT_HERE = "teleport start";
const NONE_HERE = "teleport end";
const PUT_HERE = "_vte";

/** Whether `parent` holds what a `<Teleport>` of `at`'s page put or left there; true where its Vue doesn't mark that. */
function holdsTeleported(at: VueInstance, parent: Element): boolean {
  const [major = 0, minor = 0, patch = 0] = (at.appContext?.app?.version ?? "")
    .split(".")
    .map(Number);
  const isMarked = major > 3 || minor > 4 || (minor === 4 && patch >= 32);
  const isLeft = (node: Node): boolean =>
    isA(node, "Comment") &&
    node.data === LEFT_HERE &&
    node.nextSibling?.nodeValue !== NONE_HERE;
  const isPut = (node: Node): boolean =>
    Object.getOwnPropertySymbols(node).some(
      ({ description }) => description === PUT_HERE
    );
  return (
    !isMarked ||
    [...parent.childNodes].some((node) => isLeft(node) || isPut(node))
  );
}

/** Those of several tags alike (core `TuneMayBe`) that may have written the use of `at`, by where it stands: those in the element it stands in, told by its line; standing in none its file writes, those in none. Every one where that element has no line. */
function amongFor(at: VueInstance, asked: Unlined): readonly TuneMayBe[] {
  const among = react.unlinedAmong(asked);
  const holder = among.length > 0 ? holderOf(at) : null;
  const stands = holder && writtenAt(holder);
  if (holder && !stands) {
    return among;
  }
  const own =
    stands && asked.use && sameFile(stands.file, asked.use.file)
      ? stands
      : null;
  const root = at.subTree?.el;
  const parent = isA(root, "Element") ? root.parentElement : null;
  const isTeleported =
    among.some(({ moves }) => moves) &&
    (!parent || holdsTeleported(at, parent));
  return among.filter(({ moves, within }) =>
    moves
      ? isTeleported
      : within?.line === own?.line && within?.column === own?.column
  );
}

/**
 * Which of `among`, tags alike ({@link amongFor}), wrote the use of `at`:
 * the only one; or, of those right in one element, the one as far in as it
 * is, where as many uses alike stand there as tags. Each of those is drawn
 * once at most, so all of them are, in their order. Null where neither
 * tells.
 */
function placeAmong(
  at: VueInstance,
  asked: Unlined,
  among: readonly TuneMayBe[]
): TuneStamp | null {
  const [only, ...others] = among;
  if (!only || others.length === 0) {
    return only?.place ?? null;
  }
  const holder = holderOf(at);
  if (!holder || among.some(({ repeats }) => repeats)) {
    return null;
  }
  const said = JSON.stringify(asked);
  const alike = [...holder.children].flatMap((each) =>
    rootedAt(each).filter(
      (one) =>
        one.parent === at.parent &&
        one.vnode?.ctx === at.vnode?.ctx &&
        JSON.stringify(vueUseOf(one)) === said
    )
  );
  return alike.length === among.length
    ? (among[alike.indexOf(at)]?.place ?? null)
    : null;
}

/** Where the use of Vue component `at` is written: at the one tag the host names for it, or, of several alike, by where it stands. Null where neither tells. */
const vuePlaceOf = (
  at: VueInstance,
  asked: Unlined
): TuneStamp | "pending" | null =>
  react.unlined(asked) ?? placeAmong(at, asked, amongFor(at, asked));

/** A Vue component's file's own name. */
const VUE_BASE = /([^/\\]+)\.vue$/u;
/** A Vue component's name as its tag has it. */
const vueTagOf = (at: VueInstance): string =>
  vueNameOf(at) ?? at.type?.__file?.match(VUE_BASE)?.[1] ?? "";

/** A Vue component's use as a call site: at its tag; or, while the host is asked, or where it tells none from the others, at line 0 of its file, named by the component's own. None where no project file wrote it. */
function vueCallOf(at: VueInstance): TuneCall[] {
  const asked = vueUseOf(at);
  if (!asked?.use) {
    return [];
  }
  const { component, file } = asked.use;
  const place = vuePlaceOf(at, asked);
  return place && place !== "pending"
    ? [{ ...place, component: vueTagOf(at) }]
    : [{ column: 0, component, file, line: 0 }];
}

/**
 * The component call sites a Vue element stands in, innermost first: each
 * instance's from the one whose file writes the element, as
 * {@link vueCallOf} names it. A library component's root starts at the
 * library component, named by its name; any other library component (no
 * `__file`) ends the chain. Null where Vue didn't render the element.
 */
const vueCalls = (el: Element): TuneCall[] | null =>
  vueInstanceOf(el) ? vueStands(el).flatMap(vueCallOf) : null;

/** A component whose use site nothing says, how far out it is, and what uses it ({@link callsPast}); `among`, the places its use may be, where that much is told. */
interface Unsaid {
  among?: readonly TuneStamp[];
  by: string;
  component: string;
  depth: number;
}

/** Those of a Vue element's use sites no tag is told for, by the file that writes each. */
const vueUnsaid = (el: Element): Unsaid[] =>
  vueStands(el)
    .filter((at) => vueUseOf(at) !== null)
    .flatMap((at, depth) => {
      const asked = vueUseOf(at);
      if (!asked?.use || vuePlaceOf(at, asked) !== null) {
        return [];
      }
      const among = amongFor(at, asked).map(({ place }) => place);
      return [
        {
          ...(among.length > 0 ? { among } : {}),
          by: asked.use.file,
          component: vueTagOf(at),
          depth,
        },
      ];
    });

/** The instances Vue element `el` stands in, innermost first, from the one whose file writes it, or the library's it is the root of, out to the first whose use no project file is known to write: an app's root, a router's page. */
function vueStands(el: Element): VueInstance[] {
  const own = writtenAt(el)?.file;
  // A library component's root: its use site names the component by its name, the file that uses it being a project's.
  const library = own ? null : vueLibraryRoot(el);
  let at: VueInstance | null | undefined = library ?? vueInstanceOf(el);
  while (at && own && !sameFile(at.type?.__file ?? "", own)) {
    at = at.parent;
  }
  const out: VueInstance[] = [];
  for (; at && (at.type?.__file || at === library); at = at.parent) {
    out.push(at);
    if (!at.parent?.type?.__file) {
      break;
    }
  }
  return out;
}

/** What each component `el` stands in was given where it is used (core `TuneGiven`); undefined where the page can't tell (none but Vue says). */
export const givenOf = (el: Element): TuneGiven[] | undefined =>
  svelteLoc(el) || !vueInstanceOf(el)
    ? undefined
    : vueStands(el).flatMap(({ type, vnode }) =>
        type?.__file && vnode
          ? [
              {
                component: type.__file,
                props: Object.keys(vnode.props ?? {}).map(camelised),
              },
            ]
          : []
      );

/** A prop's name as its component declares it (`side-offset` is `sideOffset`). */
const camelised = (name: string): string =>
  name.replace(HYPHENED, (_, letter: string) => letter.toUpperCase());

/**
 * The components that drew Vue element `el` as their own root, though
 * another file writes it: one passed to a component that renders what it is
 * passed as itself (`<Primitive as-child>`), which takes the class its use
 * gives. Innermost first.
 */
function vueRoots(el: Element): VueInstance[] {
  const own = writtenAt(el)?.file;
  const out: VueInstance[] = [];
  for (
    let at = vueInstanceOf(el);
    own && at?.parent && at.subTree?.el === el;
    at = at.parent
  ) {
    const component = at.type?.__file ?? vueNameOf(at);
    if (component && sameFile(component, own)) {
      break;
    }
    out.push(at);
  }
  return out;
}

/** The use sites of the components that drew Vue element `el` as their own root ({@link vueRoots}), named as {@link vueCalls} names one. */
export const vueRootOf = (el: Element): TuneCall[] =>
  vueRoots(el).flatMap(vueCallOf);

/** The component call sites an element stands in, innermost first: Svelte's dev stack, else Vue's instances, else React's owners, as far out as each one's place is known: the next one out is another component's use, never one's that isn't. */
export function callsOf(el: Element): TuneCall[] {
  const calls: TuneCall[] = [];
  for (
    let at: SvelteFrame | null | undefined = svelteParent(el);
    at;
    at = at.parent
  ) {
    if (at.type === "component") {
      calls.push({
        file: at.file,
        line: at.line,
        column: at.column + 1,
        component: at.componentTag ?? "component",
      });
    }
  }
  if (calls.length > 0 || svelteLoc(el)) {
    return calls;
  }
  const vue = vueCalls(el);
  if (vue) {
    return vue;
  }
  return (reactRead(el)?.uses ?? []).map(callOfUse);
}

/** A React use site as a call's: its place and its component. */
const callOfUse = ({ component, column, file, line }: TuneCall): TuneCall => ({
  column,
  component,
  file,
  line,
});

/** The components round `el`, innermost first (core `TuneWrap`); undefined where the page can't tell (none but React says). */
export const wrapsOf = (el: Element): TuneWrap[] | undefined => {
  const read = svelteLoc(el) ? null : reactRead(el);
  return read?.wraps?.map(({ place, uses }) => ({
    calls: uses.map(callOfUse),
    stamp: { column: place.column, file: place.file, line: place.line },
  }));
};

/** Whether a component round `el` is one whose tag isn't known, so which are isn't told ({@link wrapsOf}). */
export const wrapsUntold = (el: Element): boolean =>
  !svelteLoc(el) && reactRead(el)?.wraps === null;

/** The use sites `el` stands in past the first whose place nothing says ({@link callsOf}; none but React's), and each component whose use site nothing says by the code that stands, with how far out it is and what uses it (`unsaid`): the component, or, a Vue one's, its file. */
export function callsPast(el: Element): {
  calls: TuneCall[];
  unsaid: readonly Unsaid[];
} {
  if (svelteLoc(el)) {
    return { calls: [], unsaid: [] };
  }
  if (vueInstanceOf(el)) {
    return { calls: [], unsaid: vueUnsaid(el) };
  }
  const read = reactRead(el);
  return {
    calls: (read?.past ?? []).map(callOfUse),
    unsaid: read?.unsaid ?? [],
  };
}

/** What writes `el`'s use site at `place`, as {@link callsPast} says it; undefined where the page doesn't say. */
export const writerOf = (el: Element, place: TuneStamp): string | undefined => {
  const key = stampKey(place);
  if (!vueInstanceOf(el)) {
    return reactRead(el)?.uses.find((use) => stampKey(use) === key)?.by;
  }
  const at = vueStands(el).find((each) =>
    vueCallOf(each).some((call) => stampKey(call) === key)
  );
  return at && vueUseOf(at)?.use?.file;
};

/** The use sites `el` stands in were `call` the one that draws the component used there, whose own nothing says ({@link callsPast}); null where that isn't the first one nothing says. */
export function callsWith(el: Element, call: TuneCall): TuneCall[] | null {
  const [first] = callsPast(el).unsaid;
  return first?.component === call.component
    ? [...callsOf(el).slice(0, first.depth), call]
    : null;
}

/** Those of `els` whose places are still being read ({@link placesDue}). */
const dueSteps = function* (els: readonly Element[]): Steps<Element[]> {
  const due: Element[] = [];
  for (const el of els) {
    if (placesDue(el)) {
      due.push(el);
    }
    yield;
  }
  return due;
};

/** `els`' places read to their end (each read is bounded, ./react-place.ts), in slices, since a page has thousands: one whose places the page keeps answers at once. */
export const placesRead = async (els: readonly Element[]): Promise<void> => {
  for (let due = els; due.length > 0;) {
    // Asked before they are looked at: a read that ends meanwhile is heard.
    const arrived = react.arrival();
    due = await sliced(dueSteps(due));
    if (due.length > 0) {
      await arrived;
    }
  }
};

/** Whether places of `el` are still being read, React's or the use sites of what Vue drew it in: what the page says of them says nothing yet. */
export const placesDue = (el: Element): boolean =>
  react.now(el) === "pending" ||
  (vueInstanceOf(el) !== undefined &&
    [...vueStands(el), ...vueRoots(el)].some((at) => {
      const asked = vueUseOf(at);
      return asked !== null && react.unlined(asked) === "pending";
    }));

/** Whether what places `el`, or what it is drawn in, is read at run time: React's fibers, Vue's instances. */
export const placesAsked = (el: Element): boolean =>
  reactDrew(el) || vueInstanceOf(el) !== undefined;

/** Why no one says which line draws `el`: React kept it through a hot update of the component that returns it (`changed`), and keeps nowhere where the new code writes it, nor has the line it had been followed there ({@link lineFollowed}); or React kept no line for it at all (`unkept`, ./react-place.ts `reactUntold`). Null where one is told, and while its places are still being read. */
export const lineUntold = (el: Element): "changed" | "unkept" | null =>
  writtenAt(el) || placesDue(el) || reactRead(el)?.own ? null : reactUntold(el);

/** The line that drew `el`, which React no longer names, told by where it stands in its file now: of `el`, and of every other element the same line drew. */
export const lineFollowed = (el: Element, at: TuneStamp): void =>
  react.follow(el, { column: at.column, file: at.file, line: at.line });

/** The lines followed in the files an update replaced let go: where they stand in the new text isn't told yet. */
export const linesLetGo = (replaced: (file: string) => boolean): void =>
  react.letGo(replaced);

/** Whether React drew `a` and `b` in one component, by its name. */
export const sameComponent = (a: Element, b: Element): boolean => {
  const name = reactRead(a)?.component;
  return name !== undefined && name === reactRead(b)?.component;
};

/** The keys (`file:line:column`) of `el`'s places read off React's fibers at run time: its own where nothing wrote it in, its use sites, and those of the components round it. Not one read off the element last rendered, which is of the code the page runs now, as a stamp is. */
export function runtimePlaces(el: Element): string[] {
  if (svelteLoc(el)) {
    return [];
  }
  const read = reactRead(el);
  if (!read) {
    return [];
  }
  const own = writtenAt(el) || read.current ? null : read.own;
  const wraps = (read.wraps ?? []).flatMap(({ place, uses }) => [
    place,
    ...uses,
  ]);
  return [
    own,
    ...[...read.uses, ...wraps].filter((use) => !use.current),
  ].flatMap((place) => (place ? [stampKey(place)] : []));
}

/** Whether the use sites the page names `el` by are those it is drawn through now: Svelte makes a component anew with an edit of what uses it, and React's are told by the elements it last rendered. A Vue one's is where the file has it as it is asked, which the element may have been drawn from before an edit. */
export const usesTold = (el: Element): boolean => {
  if (svelteLoc(el)) {
    return true;
  }
  const read = reactRead(el);
  return (
    read !== null &&
    read.unsaid.length === 0 &&
    read.uses.every((use) => use.current)
  );
};

/** A Vue file's name, as a stamp has it. */
const VUE_STAMP = /^(.+\.vue):\d+:\d+:/u;

/**
 * Every place of the file that writes `el` the page draws an element from,
 * each once, by the code it runs, where an edit may move the file's lines
 * with no update sent (agent tune/moved-lines.ts): a Vue file's, and a
 * Svelte file's that calls no component and holds no block. Null for any
 * other.
 */
export function placesDrawn(el: Element): TuneDrawn[] | null {
  const doc = el.ownerDocument;
  const drawn = new Map<string, TuneDrawn>();
  const add = (each: Element) => {
    const at = writtenAt(each);
    if (at) {
      const { column, line } = at;
      drawn.set(`${line}:${column}`, { column, line, tag: each.localName });
    }
  };
  const vue = el.getAttribute(STAMP_ATTRIBUTE)?.match(VUE_STAMP)?.[1];
  if (vue !== undefined) {
    const from = `[${STAMP_ATTRIBUTE}^="${CSS.escape(`${vue}:`)}"]`;
    for (const each of doc.querySelectorAll(from)) {
      add(each);
    }
    return [...drawn.values()];
  }
  const file = svelteLoc(el)?.file;
  if (file === undefined) {
    return null;
  }
  for (const each of doc.getElementsByTagName("*")) {
    if (svelteParent(each)?.file === file) {
      return null;
    }
    if (svelteLoc(each)?.file === file) {
      add(each);
    }
  }
  return [...drawn.values()];
}

/** The page's elements put where their file has them now ({@link TuneMoved}), in every one of `docs`: a Svelte one's place as Svelte keeps it, any other's stamp; and the use sites the host was asked of, asked again. */
export function linesPut(
  docs: readonly Document[],
  { file, places }: TuneMoved
): void {
  react.letGo(() => false);
  const svelte = new Map(
    places.map(({ from, to }) => [
      `${from.line}:${from.column - 1}`,
      { column: to.column - 1, line: to.line },
    ])
  );
  const put = places.map(({ from, to }) => ({
    from: `${file}:${from.line}:${from.column}:`,
    to: `${file}:${to.line}:${to.column}:`,
  }));
  for (const doc of docs) {
    moveSvelte(doc.getElementsByTagName("*"), file, svelte);
    // Found by their old stamps first: one's new place is another's old one.
    const found = put.map(({ from }) => [
      ...doc.querySelectorAll(`[${STAMP_ATTRIBUTE}^="${CSS.escape(from)}"]`),
    ]);
    for (const [at, { from, to }] of put.entries()) {
      for (const el of found[at] ?? []) {
        const tag = el.getAttribute(STAMP_ATTRIBUTE)?.slice(from.length);
        el.setAttribute(STAMP_ATTRIBUTE, `${to}${tag ?? el.localName}`);
      }
    }
  }
}

/**
 * The places an element in a snippet may be written at besides the one its
 * page names. Svelte names a `<svelte:element>` by the file of the component
 * running as it is made, at its own line and column, and a snippet passed on
 * runs in the component it was passed to: the file that holds it is then one
 * it is used from, and the host says which (agent svelte-place.ts). Empty
 * for an element no snippet of its component's draws.
 */
export function snippetPlaces(el: Element): TuneStamp[] {
  const loc = svelteLoc(el);
  let around = svelteParent(el);
  while (around && around.type !== "render" && around.type !== "component") {
    around = around.parent ?? null;
  }
  if (!loc || around?.type !== "render") {
    return [];
  }
  return [...new Set(callsOf(el).map(({ file }) => file))]
    .filter((file) => file !== loc.file)
    .map((file) => ({ file, line: loc.line, column: loc.column + 1 }));
}

/** What a press can land on as a control of its own: the element a person means when they click its label or glyph. */
const INTERACTIVE =
  'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="option"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="checkbox"], [role="radio"], [role="switch"]';

/** A frame of Svelte's dev stack as a key: its kind and where it is written. */
const frameKey = (frame: SvelteFrame): string =>
  `${frame.type}:${frame.file}:${frame.line}:${frame.column}`;

/** The keys of an element's dev stack, innermost first. */
const framesOf = (el: Element | null): string[] => {
  const keys: string[] = [];
  for (
    let at: SvelteFrame | null | undefined = el ? svelteParent(el) : null;
    at;
    at = at.parent
  ) {
    keys.push(frameKey(at));
  }
  return keys;
};

/**
 * Whether `el` begins one item of a repeated list: the outermost element
 * one pass of an `each` draws, itself or as the one component that pass
 * draws (a tile, a row, a card), which its parent is drawn outside of.
 */
const beginsItem = (el: Element): boolean => {
  const mine = framesOf(el);
  const theirs = new Set(framesOf(el.parentElement));
  let components = 0;
  for (const key of mine) {
    if (key.startsWith("component:")) {
      components += 1;
      if (components > 1) {
        return false;
      }
    } else if (key.startsWith("each:")) {
      return !theirs.has(key);
    }
  }
  return false;
};

/**
 * The elements from `target` out to its frame (a stage's story frame, else
 * the page's body), innermost first, stamped or not: an element needs a box
 * to have handles, not a source line.
 */
export const ladderOf = (target: Element): Element[] => {
  const ladder: Element[] = [];
  for (let at: Element | null = target; at; at = at.parentElement) {
    if (at.matches("[data-cawco-story], body, html")) {
      break;
    }
    ladder.push(at);
  }
  return ladder;
};

/** Landmarks and scheme panes that frame whole sections rather than list items. */
const SECTION_WRAPPER = "section, main, [data-scheme]";

/**
 * The rung a click means (the pitch's click on a tile choosing the tile):
 * as a design tool selects the group under the pointer before its layers
 * (Figma's and Framer's click), the click chooses the nearest control it
 * lands in (a button, a link, a field, a tab) or the nearest item of a
 * repeated list in the same component (a tile, a row, a card — never a
 * section/scheme wrapper or an outer loop outside a nested component),
 * else the element it landed on.
 * The same rule holds at every width; Cmd/Ctrl+click selects the deepest
 * stamped element directly, a double-click goes one step in, and the face
 * steps out to the parent and back.
 */
export const meantRung = (ladder: Element[]): number => {
  let crossedComponent = false;
  for (let i = 0; i < ladder.length; i += 1) {
    const el = ladder[i];
    if (!el) {
      continue;
    }
    if (el.matches(INTERACTIVE)) {
      return i;
    }
    if (!(crossedComponent || el.matches(SECTION_WRAPPER)) && beginsItem(el)) {
      return i;
    }
    if (beginsComponent(el)) {
      crossedComponent = true;
    }
  }
  return 0;
};

/**
 * The rung one click selects: Cmd/Ctrl+click lands directly on the deepest
 * stamped element, a double-click inside the currently chosen element steps
 * one rung inward, and a plain click picks {@link meantRung}.
 */
export function pickRung(
  ladder: Element[],
  lastEl: Element | null,
  event: Pick<MouseEvent, "ctrlKey" | "detail" | "metaKey">
): number {
  if (event.metaKey || event.ctrlKey) {
    return 0;
  }
  const inside = lastEl && event.detail >= 2 ? ladder.indexOf(lastEl) : -1;
  return inside > 0 ? inside - 1 : meantRung(ladder);
}

/** What a person calls an element: its component, else its tag. */
/** The most of an element's own words its name quotes. Ours: a tile's title, a button's label. */
const NAME_WORDS = 32;

/** Whether `el` is the outermost element its innermost component draws. */
const beginsComponent = (el: Element): boolean => {
  const own = framesOf(el).find((key) => key.startsWith("component:"));
  return own !== undefined && !framesOf(el.parentElement).includes(own);
};

/** Text a reader never sees: a screen reader's own words (`sr-only`), hidden or inert parts, and what isn't text. */
const UNSEEN_TEXT =
  '.sr-only, [hidden], [aria-hidden="true"], script, style, template, noscript, svg';
/** Elements that run inline with the words beside them: their text joins one line. */
const INLINE_TEXT = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "cite",
  "code",
  "data",
  "em",
  "i",
  "kbd",
  "label",
  "mark",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
]);

/**
 * The first line of what an element shows as words: its text in document
 * order, the parts a reader never sees left out, ending where a block of
 * other text begins. Read from the tree alone, so naming an element forces
 * no style or layout.
 */
function firstLineOf(el: Element): string {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let line = "";
  let block: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    const hidden = parent?.closest(UNSEEN_TEXT);
    if (!parent || (hidden && el.contains(hidden))) {
      continue;
    }
    const text = node.textContent ?? "";
    const here = blockOf(parent, el);
    if (text.trim() && block && here !== block) {
      break;
    }
    if (text.trim()) {
      block = here;
    }
    line += text;
  }
  return line.replace(SPACE_RUN, " ").trim();
}

/** The nearest element from `from` up to `el` whose words stand on a line of their own (any but an inline element). */
const blockOf = (from: Element, el: Element): Element => {
  for (let at: Element | null = from; at && at !== el; at = at.parentElement) {
    if (!INLINE_TEXT.has(at.localName)) {
      return at;
    }
  }
  return el;
};

const SPACE_RUN = /\s+/gu;

/** An element's own words: its label, else the first line of a control's or a text element's words; none for a container of other text. */
const wordsOf = (el: Element): string => {
  const label = el.getAttribute("aria-label")?.trim();
  if (label) {
    return label;
  }
  const leaf = [...el.children].every(
    (child) =>
      isA(child, "SVGElement") ||
      child.matches(UNSEEN_TEXT) ||
      !child.textContent?.trim()
  );
  if (!(leaf || el.matches(INTERACTIVE))) {
    return "";
  }
  const line = firstLineOf(el);
  return line.length > NAME_WORDS ? `${line.slice(0, NAME_WORDS - 1)}…` : line;
};

/**
 * What a person calls the element chosen: its component where it is the
 * component's outermost element (a tile is `OptionGroupItem`), else its
 * tag (`span`, `h2`), with its own words where it has them, so a step to
 * its parent or child names another element.
 */
export const nameOf = (el: Element): string => {
  const kind = beginsComponent(el)
    ? (callsOf(el)[0]?.component ?? el.localName)
    : el.localName;
  const said = wordsOf(el);
  return said ? `${kind} “${said}”` : kind;
};
