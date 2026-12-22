/**
 * The elevation settings the app already has (theme.css's surface recipes,
 * tokens.css's pane root, design.css's shelf), and the surfaces of the
 * desk's work layout a dial sets them on: each surface's root, the classes
 * that carry its elevation today, and the setting it stands at today. The
 * dials draw nothing new: a dial's option is one of these settings, put on
 * the surface's own root in place of today's, or for the tabs, on their
 * strip as the strip's fill rule.
 */

/**
 * Each setting for a surface's root, by its own name, as the classes that
 * apply it: each paints a ground and stands what is in it on the level
 * under that ground, the two together, so what stands in a surface counts
 * its greys from the ground it stands on. A ground alone (`ground-below`,
 * `ground-above`) is a part's paint, never a surface's: its contents would
 * count from a rung that is not under them.
 */
const SETTINGS = {
  "level-pane-down": ["level-pane-down", "ground-here"],
  "step-down": ["ground-below", "steps-down"],
  recess: ["recess"],
  "ground-here": ["ground-here"],
  lift: ["lift"],
  "surface-step": ["surface-step"],
  "glass-ground": ["glass-ground"],
  surface: ["surface"],
  "level-pane": ["level-pane", "ground-here"],
  "shelf-ground": ["level-pane-down", "shelf-ground"],
} as const satisfies Record<string, readonly string[]>;

const STRIP = '[data-slot="top-bar"] [data-slot="ff-tabs-list"]';

/**
 * A tab's fill, by its own name: a ground on the tab's `::before`, put by a
 * rule on its strip as the strip's own fill is (fluid-tabs strips.ts), so a
 * tab's words and controls keep the rung they stand on. The chosen tab
 * stands at the pane's level, the other tabs at the bar's, the pane's frame.
 */
const OPEN_TAB_FILLS = {
  "ground-below": [
    "[&_[data-slot=ff-tab][data-tab-item-selected]]:before:ground-below",
  ],
  "ground-here": [
    "[&_[data-slot=ff-tab][data-tab-item-selected]]:before:ground-here",
  ],
  "ground-above": [
    "[&_[data-slot=ff-tab][data-tab-item-selected]]:before:ground-above",
  ],
} as const satisfies Record<string, readonly string[]>;
const OTHER_TAB_FILLS = {
  none: [],
  "ground-here": ["[&_[data-slot=ff-tab]]:before:ground-here"],
  "ground-below": [
    "[&_[data-slot=ff-tab]:not([data-tab-item-selected])]:before:ground-below",
  ],
  "ground-above": [
    "[&_[data-slot=ff-tab]:not([data-tab-item-selected])]:before:ground-above",
  ],
} as const satisfies Record<string, readonly string[]>;

type Setting =
  | keyof typeof SETTINGS
  | keyof typeof OPEN_TAB_FILLS
  | keyof typeof OTHER_TAB_FILLS;

/** A surface whose root takes a setting in place of today's classes. */
interface RootSurface {
  /**
   * The settings its dial offers: each one the surface draws apart from
   * the others in light or dark, where it stands. One that draws the same
   * as another in both schemes is left out (`surface-flow` beside `lift`;
   * on the bar, `step-down` beside today's `shelf-ground`; on the side
   * pane, flush against the conversation with no edge, every step up
   * beside `surface-step`).
   */
  options: readonly (keyof typeof SETTINGS)[];
  /** Its root in the shell, as the shell marks it. */
  selector: string;
  /** The setting it stands at today. */
  today: keyof typeof SETTINGS;
  /** The classes that carry today's setting on its root, taken off while another stands. */
  todayClasses: readonly string[];
}

/** Tabs whose fill a rule on their strip paints: the strip takes the fill's rule in place of today's. */
interface FillSurface {
  fills: Readonly<Record<string, readonly string[]>>;
  /** The fill it stands at today, its rule the strip's own (fluid-tabs strips.ts). */
  today: string;
}

type Surface = RootSurface | FillSurface;

/** The work layout's surfaces, by the arg each dial sets. */
const SURFACES = {
  sidebar: {
    options: [
      "level-pane-down",
      "step-down",
      "recess",
      "ground-here",
      "lift",
      "surface-step",
      "glass-ground",
      "surface",
      "level-pane",
    ],
    selector: '[data-slot="rail"]',
    // A step below the conversation, at the pane's frame (Shell).
    today: "level-pane-down",
    todayClasses: ["level-pane-down", "ground-here"],
  },
  tabBar: {
    options: [
      "shelf-ground",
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
    // At the pane's frame, its ground a step below the tabs (Shell).
    todayClasses: [
      "level-pane-down",
      "desk:not-coarse:data-hosting:shelf-ground",
      "desk:not-portrait:data-hosting:shelf-ground",
    ],
  },
  // The chosen tab, at the pane's level and on its ground today.
  tab: { fills: OPEN_TAB_FILLS, today: "ground-here" },
  // Every other tab, on the ground of the pane's frame today.
  otherTabs: { fills: OTHER_TAB_FILLS, today: "ground-here" },
  conversation: {
    options: [
      "step-down",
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

type OptionsOf<S> = S extends { options: readonly (infer O)[] }
  ? O
  : S extends { fills: infer F }
    ? keyof F
    : never;
/** The settings a surface's dial offers. */
export type OptionOf<N extends SurfaceName> = OptionsOf<(typeof SURFACES)[N]>;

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

/** Puts the chosen fill's rule on every strip of the bar, in place of the one standing. */
function setFill(root: HTMLElement, surface: FillSurface, setting: Setting) {
  const every = Object.values(surface.fills).flat();
  const on = surface.fills[setting] ?? surface.fills[surface.today] ?? [];
  for (const strip of root.querySelectorAll(STRIP)) {
    setClasses(strip, every, on);
  }
}

/**
 * Puts each surface's chosen setting on its root in the element `root`
 * holds, and keeps it there as the shell redraws its classes. A surface at
 * today's setting, or at one it does not offer (a value a dial kept from
 * before its options changed), is drawn as the shell draws it. A recipe's inset
 * (`steps-in`) is held at the surface's own, so a setting moves its ground,
 * edge and shadow alone, never what stands in it.
 */
export function elevate(root: HTMLElement, chosen: Elevations): () => void {
  /** The inset each root stood at before a setting touched it. */
  const insets = new WeakMap<Element, [string, string]>();

  const setRoot = (surface: RootSurface, setting: Setting) => {
    const known = (surface.options as readonly string[]).includes(setting);
    const atToday = !known || setting === surface.today;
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
        atToday
          ? surface.todayClasses
          : SETTINGS[setting as keyof typeof SETTINGS]
      );
      holdInset(node, insets.get(node), atToday);
    }
  };

  const setSurface = (name: SurfaceName, surface: Surface) => {
    if ("fills" in surface) {
      setFill(root, surface, chosen[name]);
    } else {
      setRoot(surface, chosen[name]);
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

/** Each surface at today's setting: the screen as the app draws it. */
export const TODAY = {
  sidebar: SURFACES.sidebar.today,
  tabBar: SURFACES.tabBar.today,
  tab: SURFACES.tab.today,
  otherTabs: SURFACES.otherTabs.today,
  conversation: SURFACES.conversation.today,
  sidePane: SURFACES.sidePane.today,
} as const satisfies Elevations;
