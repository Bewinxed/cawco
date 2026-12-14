/**
 * Tune's face fed as the page answers it (core stage-tune.ts
 * `TuneSelection`), for its states file: the option tile "Separate branch"
 * in Where code goes and the Retry change button under a refused pick, as
 * the engine's trace read them on the dashboard's own stage (tsk-630's run:
 * the tile's padding in the item's tiles branch, its corner, type and ink
 * in the chip recipe it wears; the button's padding across `px-2`, off the
 * house steps). The steps resolve on the Settings card's 4px grid, as the
 * element resolves them there; an ink is its token, so it draws in the
 * scheme the face is judged in.
 */
import {
  arbitraryClassOf,
  manualValueOf,
  type TuneOffer,
  type TuneOffers,
  type TunePart,
  type TuneReached,
  type TuneRemoveReached,
  type TuneSelection,
  type TuneStep,
  type TuneWritten,
} from "@cawco/core/stage-tune";
import { tuneWords } from "@cawco/core/words/tune";

const SPACING: TuneStep[] = [
  ["space-1", "4px"],
  ["space-2", "8px"],
  ["space-3", "12px"],
  ["space-4", "16px"],
  ["space-6", "24px"],
  ["space-8", "32px"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--spacing-${name}`,
  value: value ?? "",
}));
const RADIUS: TuneStep[] = [
  ["xs", "4px"],
  ["sm", "8px"],
  ["lg", "12px"],
  ["xl", "16px"],
  ["pill", "999px"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--radius-${name}`,
  value: value ?? "",
}));
const TYPE: TuneStep[] = [
  ["sm", "12px"],
  ["base", "14px"],
  ["lg", "18px"],
  ["xl", "24px"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--text-${name}`,
  value: value ?? "",
}));
const INK: TuneStep[] = [
  ["tx", "var(--color-tx)"],
  ["tx-2", "var(--color-tx-2)"],
  ["tx-3", "var(--color-tx-3)"],
  ["accent", "var(--color-accent)"],
  ["on-accent", "var(--color-on-accent)"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--color-${name}`,
  value: value ?? "",
}));
/** A fill's steps: the ladder's grounds where the piece stands, then the interface greys and the accent. */
const FILL: TuneStep[] = [
  { name: "ground", token: "--ground", value: "var(--ground)" },
  { name: "ground-down", token: "--ground-down", value: "var(--ground-down)" },
  ...[
    ["ui", "var(--color-ui)"],
    ["ui-2", "var(--color-ui-2)"],
    ["accent", "var(--color-accent)"],
  ].map(([name, value]) => ({
    name: name ?? "",
    token: `--color-${name}`,
    value: value ?? "",
  })),
];
const STROKE_COLOR: TuneStep[] = [
  ["ui", "var(--color-ui)"],
  ["ui-2", "var(--color-ui-2)"],
  ["ui-3", "var(--color-ui-3)"],
  ["accent", "var(--color-accent)"],
  ["tx", "var(--color-tx)"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--color-${name}`,
  value: value ?? "",
}));
const SHADOW: TuneStep[] = [];
const tokensOf = (steps: TuneStep[]) => steps.map((one) => one.token);

const ITEM = "src/lib/components/ui/option-group/option-group-item.svelte:62";
const TILES = "src/lib/components/ui/option-group/option-tiles.svelte:78";
const CHIP = "src/lib/components/ui/chip/index.ts:76";
const BEYOND_CHIP = [
  "src/lib/cawco/spawn/NewSessionForm.svelte",
  "src/lib/cawco/spawn/ChoiceChip.svelte",
  "src/lib/cawco/spawn/SkillChip.svelte",
  "src/lib/cawco/project/settings/RepoGit.svelte",
  "src/lib/cawco/tasks/TasksEnter.svelte",
  "src/lib/cawco/project/settings/MemberSetup.svelte",
  "src/lib/cawco/side/TrayChip.svelte",
  "src/lib/cawco/config/AccountColumn.svelte",
];
/** The tile's own rule in the dashboard's components layer, where a written band of it stands. */
const TILE_RULE = "src/lib/components/ui/option-group/option-tiles.css:14";
const TILES_NOTE =
  'Only while `group.layout === "tiles" && !(tile === "picture")`.';

const NARROW = { from: null, to: 640 };

const source = (
  at: string,
  steps: TuneStep[],
  reach: { here: number; graph: number; beyond?: string[] },
  note: string | null = null,
  widths: Pick<TuneReached, "beaten" | "covers"> = {
    covers: NARROW,
    beaten: null,
  },
  set = ""
): TuneReached => ({
  at,
  set,
  note,
  ...widths,
  here: reach.here,
  graph: reach.graph,
  beyond: reach.beyond ?? [],
  files: [at.split(":")[0] ?? at, ...(reach.beyond ?? [])],
  plan: JSON.stringify({ at }),
  steps: tokensOf(steps),
});
/** A change's offer at a scope. */
type Offer = TuneOffer<TuneReached>;

/** One place: a write; several: the places he picks among, with why Tune can't pick. */
const writes = (...sources: TuneReached[]): Offer => {
  if (sources.length < 2) {
    return { kind: "write", sources, why: "", brief: "" };
  }
  const conditions = [
    ...new Set(sources.flatMap((one) => (one.note ? [one.note] : []))),
  ];
  return {
    kind: "places",
    sources,
    why: tuneWords.placesWhy(sources.length, conditions),
    brief: "",
  };
};

/** The agent's: no place Tune can write, drawn on the element alone. */
const refused = (
  _code: string,
  words: string,
  _offers: ("line" | "every" | "pin")[]
): Offer => ({
  kind: "agent",
  sources: [
    {
      at: "",
      set: "",
      note: null,
      covers: { from: null, to: null },
      beaten: null,
      here: 1,
      graph: 1,
      beyond: [],
      files: [],
      plan: "",
      steps: tokensOf([...SPACING, ...RADIUS, ...TYPE, ...INK, ...FILL]),
    },
  ],
  why: words,
  brief: "",
});

/** Remove at a scope as a write's first source would answer it: the class it writes there deleted; the agent's where the change is. */
const removeAt = (
  offer: Offer,
  sides: TunePart["sides"]
): TuneOffer<TuneRemoveReached> | null => {
  const [first] = offer.sources;
  if (!first) {
    return null;
  }
  return {
    kind: offer.kind,
    why: offer.why,
    brief: offer.brief,
    sources: [
      {
        alone: sides,
        at: first.at,
        set: first.set,
        note: first.note,
        beyond: first.beyond,
        covers: first.covers,
        files: first.files,
        graph: first.graph,
        here: first.here,
        plan: first.plan,
      },
    ],
  };
};

const part = (
  field: string,
  sides: TunePart["sides"],
  set: string,
  value: string,
  step: string | null,
  scopes: TuneOffers["change"],
  off: string | null = null
): TunePart => ({
  field,
  sides,
  set,
  value,
  step,
  off,
  inherited: null,
  offers: {
    change: scopes,
    remove: {
      line: removeAt(scopes.line, sides),
      every: removeAt(scopes.every, sides),
    },
  },
  fallback: set ? { value: "0px", kind: "default", from: null } : null,
});

const tileBranch = (steps: TuneStep[]) =>
  writes(source(ITEM, steps, { here: 3, graph: 3 }, TILES_NOTE));

const surfaceProps = (
  scopeOf: (steps: TuneStep[]) => TuneOffers["change"],
  defaults: {
    bg: { set: string; step: string | null; value: string };
    borderColor: { set: string; step: string | null; value: string };
    borderWidth: { set: string; value: string };
    outlineColor: { set: string; step: string | null; value: string };
    outlineWidth: { set: string; value: string };
    shadow: { set: string; step: string | null; value: string };
  }
): TuneSelection["properties"] => [
  {
    property: "background-color",
    steps: FILL,
    parts: [
      part(
        "all",
        ["all"],
        defaults.bg.set,
        defaults.bg.value,
        defaults.bg.step,
        scopeOf(FILL)
      ),
    ],
  },
  {
    property: "border-width",
    steps: [],
    parts: [
      part(
        "all",
        ["top", "right", "bottom", "left"],
        defaults.borderWidth.set,
        defaults.borderWidth.value,
        null,
        scopeOf([])
      ),
    ],
  },
  {
    property: "border-color",
    steps: STROKE_COLOR,
    parts: [
      part(
        "all",
        ["top", "right", "bottom", "left"],
        defaults.borderColor.set,
        defaults.borderColor.value,
        defaults.borderColor.step,
        scopeOf(STROKE_COLOR)
      ),
    ],
  },
  {
    property: "outline-width",
    steps: [],
    parts: [
      part(
        "all",
        ["all"],
        defaults.outlineWidth.set,
        defaults.outlineWidth.value,
        null,
        scopeOf([])
      ),
    ],
  },
  {
    property: "outline-color",
    steps: STROKE_COLOR,
    parts: [
      part(
        "all",
        ["all"],
        defaults.outlineColor.set,
        defaults.outlineColor.value,
        defaults.outlineColor.step,
        scopeOf(STROKE_COLOR)
      ),
    ],
  },
  {
    property: "box-shadow",
    steps: SHADOW,
    parts: [
      part(
        "all",
        ["all"],
        defaults.shadow.set,
        defaults.shadow.value,
        defaults.shadow.step,
        scopeOf(SHADOW)
      ),
    ],
  },
];

/** Which of the tile's values the trace can't write (the states no press reaches), or where a wider class of the tile's wins over what Every use writes (`beaten`). */
export type TileBlocked = "none" | "computed" | "twice" | "beaten";

/** The option tile "Separate branch", as the page answers its click. */
export function optionTile(blocked: TileBlocked = "none"): TuneSelection {
  const across =
    blocked === "computed"
      ? refused(
          "computed",
          tuneWords.computed(["px-$", "{pad}"].join(""), ITEM),
          ["pin"]
        )
      : tileBranch(SPACING);
  const radiusLine =
    blocked === "twice"
      ? writes(
          source(TILES, RADIUS, { here: 3, graph: 3 }),
          source(ITEM, RADIUS, { here: 3, graph: 3 })
        )
      : writes(source(TILES, RADIUS, { here: 3, graph: 3 }));
  // Every use at a phone's width and up writes a band of the tile's rule in the components layer, which the tile's own desk corner class wins over from 900 px.
  const chip =
    blocked === "beaten"
      ? writes(
          source(TILE_RULE, RADIUS, { here: 3, graph: 3 }, null, {
            covers: { from: 640, to: null },
            beaten: { by: "desk:rounded-xl", from: 900 },
          })
        )
      : writes(
          source(CHIP, RADIUS, { here: 3, graph: 5, beyond: BEYOND_CHIP })
        );
  return {
    id: `tile-${blocked}`,
    ladder: { parent: true, child: true },
    name: "OptionGroupItem “Separate branch”",
    at: "src/lib/components/ui/option-group/option-group-item.svelte:48",
    properties: [
      {
        property: "padding",
        steps: SPACING,
        parts: [
          part(
            "x",
            ["left", "right"],
            "px-space-3",
            "12px",
            "--spacing-space-3",
            {
              line: across,
              every: across,
            }
          ),
          part(
            "y",
            ["top", "bottom"],
            "py-space-2",
            "8px",
            "--spacing-space-2",
            {
              line: tileBranch(SPACING),
              every: tileBranch(SPACING),
            }
          ),
        ],
      },
      {
        property: "margin",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["top", "right", "bottom", "left"],
            "*, ::file-selector-button",
            "0px",
            null,
            {
              line: writes(source(TILES, SPACING, { here: 3, graph: 3 })),
              every: refused(
                "reset",
                tuneWords.reset("margin", "*, ::file-selector-button"),
                ["line", "pin"]
              ),
            },
            "0"
          ),
        ],
      },
      {
        property: "gap",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["row", "column"],
            "gap-0",
            "0px",
            null,
            {
              line: tileBranch(SPACING),
              every: tileBranch(SPACING),
            },
            "gap-0"
          ),
        ],
      },
      {
        property: "radius",
        steps: RADIUS,
        parts: [
          part(
            "all",
            ["top-left", "top-right", "bottom-right", "bottom-left"],
            "rounded-sm",
            "8px",
            "--radius-sm",
            { line: radiusLine, every: chip }
          ),
        ],
      },
      {
        property: "font-size",
        steps: TYPE,
        parts: [
          part("all", ["all"], "text-base", "14px", "--text-base", {
            line: writes(source(TILES, TYPE, { here: 3, graph: 3 })),
            every: writes(
              source(CHIP, TYPE, { here: 3, graph: 5, beyond: BEYOND_CHIP })
            ),
          }),
        ],
      },
      {
        property: "color",
        steps: INK,
        parts: [
          part("all", ["all"], "text-tx", "var(--color-tx)", "--color-tx", {
            line: writes(source(TILES, INK, { here: 3, graph: 3 })),
            every: writes(
              source(CHIP, INK, { here: 3, graph: 5, beyond: BEYOND_CHIP })
            ),
          }),
        ],
      },
      ...surfaceProps(
        (steps) => ({
          line: writes(source(TILES, steps, { here: 3, graph: 3 })),
          every: writes(
            source(CHIP, steps, { here: 3, graph: 5, beyond: BEYOND_CHIP })
          ),
        }),
        {
          bg: {
            set: "ground-here",
            step: "--ground",
            value: "var(--ground)",
          },
          borderWidth: { set: "border", value: "1px" },
          borderColor: {
            set: "border-ui-2",
            step: "--color-ui-2",
            value: "var(--color-ui-2)",
          },
          outlineWidth: { set: "outline-0", value: "0px" },
          outlineColor: {
            set: "outline-accent",
            step: "--color-accent",
            value: "var(--color-accent)",
          },
          shadow: { set: "shadow-none", step: null, value: "none" },
        }
      ),
    ],
  };
}

const BUTTON_XS = "src/lib/components/ui/button/button.svelte:51";
const RETRY = "src/lib/cawco/project/settings/RowFault.svelte:172";
const retrySite = (steps: TuneStep[]) =>
  writes(source(RETRY, steps, { here: 1, graph: 1 }));
const xsEvery = (steps: TuneStep[]) =>
  writes(
    source(BUTTON_XS, steps, {
      here: 1,
      graph: 1,
      beyond: [
        "src/lib/cawco/transcript/CopyButton.svelte",
        "src/lib/cawco/preview/PinCard.svelte",
        "src/lib/cawco/tasks/TaskRow.svelte",
        "src/lib/cawco/side/TrayChip.svelte",
      ],
    })
  );

/** Retry change under a refused pick: the kit's extra-small ghost button, its padding across `px-2` (8px), off the house steps. */
export function retryChange(): TuneSelection {
  return {
    id: "retry",
    ladder: { parent: true, child: true },
    name: "Button “Retry change”",
    at: RETRY,
    properties: [
      {
        property: "padding",
        steps: SPACING,
        parts: [
          part(
            "x",
            ["left", "right"],
            "px-2",
            "8px",
            null,
            {
              line: retrySite(SPACING),
              every: xsEvery(SPACING),
            },
            "px-2"
          ),
          part(
            "y",
            ["top", "bottom"],
            "py-0",
            "0px",
            null,
            {
              line: retrySite(SPACING),
              every: xsEvery(SPACING),
            },
            "py-0"
          ),
        ],
      },
      {
        property: "margin",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["top", "right", "bottom", "left"],
            "*, ::file-selector-button",
            "0px",
            null,
            {
              line: retrySite(SPACING),
              every: refused(
                "reset",
                tuneWords.reset("margin", "*, ::file-selector-button"),
                ["line", "pin"]
              ),
            },
            "0"
          ),
        ],
      },
      {
        property: "gap",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["row", "column"],
            "gap-space-1",
            "4px",
            "--spacing-space-1",
            {
              line: retrySite(SPACING),
              every: xsEvery(SPACING),
            }
          ),
        ],
      },
      {
        property: "radius",
        steps: RADIUS,
        parts: [
          part(
            "all",
            ["top-left", "top-right", "bottom-right", "bottom-left"],
            "rounded-lg",
            "12px",
            "--radius-lg",
            {
              line: retrySite(RADIUS),
              every: refused(
                "kit-joins",
                tuneWords.kitJoins("Button", "rounded-lg"),
                ["line", "pin"]
              ),
            }
          ),
        ],
      },
      {
        property: "font-size",
        steps: TYPE,
        parts: [
          part("all", ["all"], "text-base", "14px", "--text-base", {
            line: retrySite(TYPE),
            every: xsEvery(TYPE),
          }),
        ],
      },
      {
        property: "color",
        steps: INK,
        parts: [
          part("all", ["all"], "text-tx", "var(--color-tx)", "--color-tx", {
            line: retrySite(INK),
            every: xsEvery(INK),
          }),
        ],
      },
      ...surfaceProps(
        (steps) => ({ line: retrySite(steps), every: xsEvery(steps) }),
        {
          bg: {
            set: "bg-transparent",
            step: null,
            value: "transparent",
          },
          borderWidth: { set: "border-0", value: "0px" },
          borderColor: {
            set: "border-ui-2",
            step: "--color-ui-2",
            value: "var(--color-ui-2)",
          },
          outlineWidth: { set: "outline-0", value: "0px" },
          outlineColor: {
            set: "outline-accent",
            step: "--color-accent",
            value: "var(--color-accent)",
          },
          shadow: { set: "shadow-none", step: null, value: "none" },
        }
      ),
    ],
  };
}

/** What a keep of the tile's corner wrote, as the stage answers it. */
export const KEPT_CORNER: TuneWritten = {
  tuned: [
    {
      file: "src/lib/components/ui/option-group/option-tiles.svelte",
      lines: { from: 78, to: 78 },
      property: "radius",
      sides: ["top-left", "top-right", "bottom-right", "bottom-left"],
      from: "rounded-sm",
      to: "max-phone:rounded-lg",
      scope: "line",
    },
  ],
  refused: [],
};

/**
 * A live-measured bench selection for any clicked element beyond the two
 * fixture traces (e.g. a span inside a tile, a heading, or a grid container):
 * every property carries the house scales and writable scopes so any element
 * on the stage can be tuned directly without a refusal banner.
 */
export function benchElement(
  id: string,
  name: string,
  at: string
): TuneSelection {
  const scopeOf = (steps: TuneStep[]) => {
    const reach = writes(source(at, steps, { here: 1, graph: 1 }));
    return { line: reach, every: reach };
  };
  return {
    id,
    ladder: { parent: true, child: true },
    name,
    at,
    properties: [
      {
        property: "padding",
        steps: SPACING,
        parts: [
          part("x", ["left", "right"], "px-0", "0px", null, scopeOf(SPACING)),
          part("y", ["top", "bottom"], "py-0", "0px", null, scopeOf(SPACING)),
        ],
      },
      {
        property: "margin",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["top", "right", "bottom", "left"],
            "m-0",
            "0px",
            null,
            scopeOf(SPACING)
          ),
        ],
      },
      {
        property: "gap",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["row", "column"],
            "gap-0",
            "0px",
            null,
            scopeOf(SPACING)
          ),
        ],
      },
      {
        property: "radius",
        steps: RADIUS,
        parts: [
          part(
            "all",
            ["top-left", "top-right", "bottom-right", "bottom-left"],
            "rounded-none",
            "0px",
            null,
            scopeOf(RADIUS)
          ),
        ],
      },
      {
        property: "font-size",
        steps: TYPE,
        parts: [part("all", ["all"], "text-base", "14px", null, scopeOf(TYPE))],
      },
      {
        property: "color",
        steps: INK,
        parts: [
          part(
            "all",
            ["all"],
            "text-tx",
            "var(--color-tx)",
            null,
            scopeOf(INK)
          ),
        ],
      },
      ...surfaceProps(scopeOf, {
        bg: { set: "bg-transparent", step: null, value: "transparent" },
        borderWidth: { set: "border-0", value: "0px" },
        borderColor: {
          set: "border-ui-2",
          step: null,
          value: "var(--color-ui-2)",
        },
        outlineWidth: { set: "outline-0", value: "0px" },
        outlineColor: {
          set: "outline-accent",
          step: null,
          value: "var(--color-accent)",
        },
        shadow: { set: "shadow-none", step: null, value: "none" },
      }),
    ],
  };
}

/**
 * A selection as the page reads it again after a keep wrote `kept`: each
 * part a kept change moved stands on its step, as the written source draws.
 */
export function readAgain(
  selection: TuneSelection,
  kept: { property: string; sides: string[]; step: string }[]
): TuneSelection {
  return {
    ...selection,
    properties: selection.properties.map((read) => ({
      ...read,
      parts: read.parts.map((one) => {
        const moved = kept.find(
          (each) =>
            each.property === read.property &&
            each.sides.join() === one.sides.join()
        );
        const step = read.steps.find((each) => each.token === moved?.step);
        if (step) {
          return { ...one, step: step.token, value: step.value, off: null };
        }
        const raw = moved ? manualValueOf(moved.step) : null;
        if (raw !== null) {
          const set = arbitraryClassOf(read.property, one.sides, raw) ?? raw;
          return { ...one, step: null, value: raw, off: raw, set };
        }
        return one;
      }),
    })),
  };
}

/** The badge's own file, where its variant options write their ink. */
const BADGE = "src/lib/components/ui/badge/badge.svelte";
/** The rail's section heading, where the count badge is drawn with a class of its own. */
const RAIL_HEAD = "src/lib/cawco/Sidebar.svelte:801";
/** Files beyond the rail that draw a badge in one of those variant options. */
const BADGE_USERS = [
  "src/lib/cawco/HookTester.svelte",
  "src/lib/cawco/MachineInventory.svelte",
  "src/lib/cawco/ToolMatrix.svelte",
  "src/lib/cawco/TopBarItem.svelte",
];
const EVERY_WIDTH = { covers: { from: null, to: null }, beaten: null };

/**
 * The rail's Running count badge chosen: its ink `text-tx` written in three
 * of the badge's own variant options (default, raised, outline) and again
 * in the class the rail's heading passes in, which the page can't tell
 * apart. Each is a place he can write, so the colour lists all four.
 */
export function railBadge(id: string, name: string, at: string): TuneSelection {
  const base = benchElement(id, name, at);
  const option = (line: number, variant: string) =>
    source(
      `${BADGE}:${line}`,
      INK,
      { here: 1, graph: 41, beyond: BADGE_USERS },
      tuneWords.variantIs("variant", variant),
      EVERY_WIDTH,
      "text-tx"
    );
  const sources = [
    option(14, "default"),
    option(17, "raised"),
    option(19, "outline"),
    source(
      RAIL_HEAD,
      INK,
      { here: 1, graph: 1 },
      tuneWords.passedIn,
      EVERY_WIDTH,
      "text-tx"
    ),
  ];
  const places: Offer = {
    kind: "places",
    sources,
    why: tuneWords.placesWhy(sources.length, ["variant"]),
    brief: "",
  };
  return {
    ...base,
    properties: base.properties.map((read) =>
      read.property === "color"
        ? {
            ...read,
            parts: read.parts.map((one) => ({
              ...one,
              set: "text-tx",
              step: "--color-tx",
              value: "var(--color-tx)",
              offers: {
                change: { line: places, every: places },
                remove: {
                  line: removeAt(places, one.sides),
                  every: removeAt(places, one.sides),
                },
              },
            })),
          }
        : read
    ),
  };
}

/** The rail's session row, written by its project utility `session-row-row` (src/design.css): Every use edits the utility; This line adds a class the compact row's rule overrides, so it is the agent's, drawn the same. */
export function railRow(id: string, name: string, at: string): TuneSelection {
  const base = benchElement(id, name, at);
  const every = writes(
    source(
      "src/design.css:3929",
      SPACING,
      { here: 6, graph: 6 },
      null,
      EVERY_WIDTH,
      "pl-space-3"
    )
  );
  const line = refused(
    "beaten",
    tuneWords.beaten(":is(:where(.group/session-row)[data-compact] &)"),
    ["every", "pin"]
  );
  return {
    ...base,
    properties: base.properties.map((read) =>
      read.property === "padding"
        ? {
            ...read,
            parts: read.parts.map((one) => ({
              ...one,
              set: "session-row-row",
              step: "--spacing-space-3",
              value: "12px",
              offers: {
                change: { line, every },
                remove: {
                  line: removeAt(line, one.sides),
                  every: removeAt(every, one.sides),
                },
              },
            })),
          }
        : read
    ),
  };
}
