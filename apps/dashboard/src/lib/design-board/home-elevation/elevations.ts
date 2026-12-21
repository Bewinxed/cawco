/**
 * The elevation settings the app already has (theme.css's surface recipes,
 * tokens.css's pane root, design.css's shelf), and the surfaces of the
 * desk's work layout a dial sets them on: each surface's root, the classes
 * that carry its elevation today, and the setting it stands at today. The
 * dials draw nothing new: a dial's option is one of these settings, put on
 * the surface's own root in place of today's.
 */

/** Each setting, by its own name, as the classes that apply it to an element. */
const SETTINGS = {
  "ground-below": ["ground-below"],
  recess: ["recess"],
  "ground-here": ["ground-here"],
  "ground-above": ["ground-above"],
  lift: ["lift"],
  "surface-step": ["surface-step"],
  "glass-ground": ["glass-ground"],
  surface: ["surface"],
  "level-pane": ["level-pane", "ground-here"],
  "shelf-ground": ["shelf-ground", "steps-down"],
} as const satisfies Record<string, readonly string[]>;

export type Setting = keyof typeof SETTINGS;

interface Surface {
  /** The element whose rule paints it today (a strip's rule for its tabs), and that rule, taken off while another stands. */
  holder?: { selector: string; classes: readonly string[] };
  /**
   * The settings its dial offers, a step down to two up: each one the
   * surface draws apart from the others in light or dark, where it stands.
   * One that draws the same as another in both schemes is left out
   * (`surface-flow` beside `lift`; on a pane at the page's level,
   * `ground-above` beside `level-pane`; on the side pane, flush against the
   * conversation with no edge, every step up beside `surface-step`).
   */
  options: readonly Setting[];
  /** Its root in the shell, as the shell marks it. */
  selector: string;
  /** The setting it stands at today. */
  today: Setting;
  /** The classes that carry today's setting on its root, taken off while another stands. */
  todayClasses: readonly string[];
}

const STRIP = '[data-slot="ff-tabs-list"]';

/** The work layout's surfaces, by the arg each dial sets. */
const SURFACES = {
  sidebar: {
    options: [
      "ground-below",
      "recess",
      "ground-here",
      "lift",
      "surface-step",
      "glass-ground",
      "surface",
      "level-pane",
    ],
    selector: '[data-slot="rail"]',
    today: "ground-here",
    // The rail paints nothing: it stands on the page's ground.
    todayClasses: [],
  },
  tabBar: {
    options: [
      "shelf-ground",
      "ground-below",
      "recess",
      "ground-here",
      "lift",
      "surface-step",
      "glass-ground",
      "surface",
      "level-pane",
    ],
    selector: '[data-slot="top-bar"]',
    today: "shelf-ground",
    todayClasses: [
      "steps-down",
      "desk:not-coarse:data-hosting:shelf-ground",
      "desk:not-portrait:data-hosting:shelf-ground",
    ],
  },
  tab: {
    options: [
      "ground-below",
      "recess",
      "ground-here",
      "ground-above",
      "lift",
      "surface-step",
      "glass-ground",
      "surface",
    ],
    selector: `[data-slot="top-bar"] ${STRIP} [data-slot="ff-tab"][data-tab-item-selected]`,
    // The strip stands at the pane's level and the chosen tab paints its
    // fill the pane's ground on its `::before` (fluid-tabs strips.ts);
    // another setting paints the tab's own box.
    today: "ground-here",
    todayClasses: [],
    holder: {
      selector: STRIP,
      classes: [
        "[&_[data-slot=ff-tab][data-tab-item-selected]]:before:ground-here",
      ],
    },
  },
  otherTabs: {
    options: [
      "ground-below",
      "recess",
      "ground-here",
      "ground-above",
      "lift",
      "surface-step",
      "glass-ground",
      "surface",
    ],
    selector: `[data-slot="top-bar"] ${STRIP} [data-slot="ff-tab"]:not([data-tab-item-selected])`,
    // Every other tab a step below the pane, its fill on its `::before`
    // (fluid-tabs strips.ts); another setting paints the tab's own box.
    today: "ground-below",
    todayClasses: [],
    holder: {
      selector: STRIP,
      classes: ["[&_[data-slot=ff-tab]]:before:ground-below"],
    },
  },
  conversation: {
    options: [
      "ground-below",
      "recess",
      "ground-here",
      "lift",
      "surface-step",
      "glass-ground",
      "surface",
      "level-pane",
    ],
    selector: '[data-slot="leaf"]',
    today: "level-pane",
    todayClasses: ["level-pane", "ground-here"],
  },
  sidePane: {
    options: [
      "recess",
      "ground-here",
      "surface-step",
      "glass-ground",
      "surface",
    ],
    selector: '[data-slot="side-card"]',
    today: "surface-step",
    todayClasses: ["surface-step"],
  },
} as const satisfies Record<string, Surface>;

type SurfaceName = keyof typeof SURFACES;
export type Elevations = Record<SurfaceName, Setting>;

/** Every class any setting puts on an element. */
const EVERY: readonly string[] = Object.values(SETTINGS).flat();

/** Adds and removes classes on `node` only where they differ, so a watch on its classes settles. */
function setClasses(
  node: Element,
  off: readonly string[],
  on: readonly string[]
): void {
  for (const token of off) {
    if (!on.includes(token) && node.classList.contains(token)) {
      node.classList.remove(token);
    }
  }
  for (const token of on) {
    if (!node.classList.contains(token)) {
      node.classList.add(token);
    }
  }
}

/** The inset a root stood at before a setting touched it: its own while a setting stands, cleared at today's. */
function holdInset(
  node: HTMLElement,
  held: [string, string] | undefined,
  atToday: boolean
): void {
  const [inset, rung] = held ?? ["", ""];
  if (atToday || !inset) {
    node.style.removeProperty("--inset");
    node.style.removeProperty("--inset-rung");
    return;
  }
  if (node.style.getPropertyValue("--inset") !== inset) {
    node.style.setProperty("--inset", inset);
    node.style.setProperty("--inset-rung", rung);
  }
}

/** Takes the rule that paints `surface` today off its holder while another setting stands, and back at today's. */
function setHolder(root: HTMLElement, surface: Surface, atToday: boolean) {
  if (!surface.holder) {
    return;
  }
  const { classes, selector } = surface.holder;
  for (const holder of root.querySelectorAll(selector)) {
    setClasses(holder, classes, atToday ? classes : []);
  }
}

/**
 * Puts each surface's chosen setting on its root in the element `root`
 * holds, and keeps it there as the shell redraws its classes. A surface at
 * today's setting is drawn as the shell draws it. A recipe's inset
 * (`steps-in`) is held at the surface's own, so a setting moves its ground,
 * edge and shadow alone, never what stands in it.
 */
export function elevate(root: HTMLElement, chosen: Elevations): () => void {
  /** The inset each root stood at before a setting touched it. */
  const insets = new WeakMap<Element, [string, string]>();

  const setSurface = (name: SurfaceName, surface: Surface) => {
    const setting = chosen[name];
    const atToday = setting === surface.today;
    setHolder(root, surface, atToday);
    for (const node of root.querySelectorAll<HTMLElement>(surface.selector)) {
      if (!insets.has(node)) {
        const style = getComputedStyle(node);
        insets.set(node, [
          style.getPropertyValue("--inset"),
          style.getPropertyValue("--inset-rung"),
        ]);
      }
      setClasses(
        node,
        [...surface.todayClasses, ...EVERY],
        atToday ? surface.todayClasses : SETTINGS[setting]
      );
      holdInset(node, insets.get(node), atToday);
    }
  };

  const apply = () => {
    for (const [name, surface] of Object.entries(SURFACES) as [
      SurfaceName,
      Surface,
    ][]) {
      setSurface(name, surface);
    }
  };

  apply();
  const watch = new MutationObserver(apply);
  watch.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => watch.disconnect();
}

/**
 * Sets to try whole: each one a setting for every surface, from settings
 * the app already has, read apart by day as by night (by day every surface
 * level or above is the same paper, told apart only by its edge, and a step
 * down the one grey).
 */
export const SETS = {
  Today: {
    sidebar: "ground-here",
    tabBar: "shelf-ground",
    tab: "ground-here",
    otherTabs: "ground-below",
    conversation: "level-pane",
    sidePane: "surface-step",
  },
  "One sheet": {
    sidebar: "level-pane",
    tabBar: "level-pane",
    tab: "ground-here",
    otherTabs: "ground-here",
    conversation: "level-pane",
    sidePane: "ground-here",
  },
  "Sunk chrome": {
    sidebar: "recess",
    tabBar: "recess",
    tab: "ground-here",
    otherTabs: "recess",
    conversation: "level-pane",
    sidePane: "ground-here",
  },
  "Sunk work": {
    sidebar: "ground-here",
    tabBar: "ground-here",
    tab: "ground-below",
    otherTabs: "ground-here",
    conversation: "recess",
    sidePane: "surface-step",
  },
  "Sunk side pane": {
    sidebar: "ground-here",
    tabBar: "level-pane",
    tab: "ground-here",
    otherTabs: "ground-here",
    conversation: "level-pane",
    sidePane: "recess",
  },
} as const satisfies Record<string, Elevations>;

export type SetName = keyof typeof SETS;

/** A surface dial's first stop: the surface takes the set's setting. */
export const FROM_SET = "From the set";
