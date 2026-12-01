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
import type {
  TunePart,
  TuneReach,
  TuneReached,
  TuneSelection,
  TuneStep,
  TuneWritten,
} from "@cawco/core/stage-tune";
import { tuneWords } from "@cawco/core/words/tune";

const SPACING: TuneStep[] = [
  ["space-1", "4px"],
  ["space-2", "7px"],
  ["space-3", "11px"],
  ["space-4", "14px"],
  ["space-5", "18px"],
  ["space-6", "21px"],
  ["space-7", "25px"],
  ["space-8", "32px"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--spacing-${name}`,
  value: value ?? "",
}));
const RADIUS: TuneStep[] = [
  ["hair", "2px"],
  ["xs", "5px"],
  ["well", "7px"],
  ["sm", "8px"],
  ["md", "10px"],
  ["lg", "12px"],
  ["modal", "18px"],
  ["pill", "999px"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--radius-${name}`,
  value: value ?? "",
}));
const TYPE: TuneStep[] = [
  ["meta", "12px"],
  ["code", "12px"],
  ["caps", "12px"],
  ["label", "13px"],
  ["body", "14px"],
  ["prose", "14px"],
  ["row", "16px"],
  ["title", "20px"],
  ["heading", "24px"],
  ["display", "32px"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--type-${name}`,
  value: value ?? "",
}));
const INK: TuneStep[] = [
  ["ink-strong", "var(--color-ink-strong)"],
  ["ink-row", "var(--color-ink-row)"],
  ["ink-muted", "var(--color-ink-muted)"],
  ["ink-subtle", "var(--color-ink-subtle)"],
  ["on-ink", "var(--color-on-ink)"],
].map(([name, value]) => ({
  name: name ?? "",
  token: `--color-${name}`,
  value: value ?? "",
}));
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
const TILES_NOTE =
  'Only while `group.layout === "tiles" && !(tile === "picture")`.';

const source = (
  at: string,
  steps: TuneStep[],
  reach: { here: number; graph: number; beyond?: string[] },
  note: string | null = null
): TuneReached => ({
  at,
  note,
  here: reach.here,
  graph: reach.graph,
  beyond: reach.beyond ?? [],
  files: [at.split(":")[0] ?? at, ...(reach.beyond ?? [])],
  plan: JSON.stringify({ at }),
  steps: tokensOf(steps),
});
const writes = (...sources: TuneReached[]): TuneReach => ({
  writable: true,
  sources,
});
const refused = (
  code: string,
  words: string,
  offers: ("line" | "every" | "pin")[]
): TuneReach => ({
  writable: false,
  refusal: { code, words, offers, pin: "" },
});
const NARROW = { from: null, to: 640 };

const part = (
  field: string,
  sides: TunePart["sides"],
  set: string,
  value: string,
  step: string | null,
  scopes: TunePart["scopes"],
  off: string | null = null
): TunePart => ({
  field,
  sides,
  set,
  value,
  step,
  off,
  inherited: null,
  covers: NARROW,
  scopes,
});

const tileBranch = (steps: TuneStep[]) =>
  writes(source(ITEM, steps, { here: 3, graph: 3 }, TILES_NOTE));

/** Which of the tile's values the trace can't write (the states no press reaches). */
export type TileBlocked = "none" | "computed" | "twice";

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
  const chip = writes(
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
            "11px",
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
            "7px",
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
          part("all", ["all"], "type-label", "13px", "--type-label", {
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
          part(
            "all",
            ["all"],
            "text-ink-strong",
            "var(--color-ink-strong)",
            "--color-ink-strong",
            {
              line: writes(source(TILES, INK, { here: 3, graph: 3 })),
              every: writes(
                source(CHIP, INK, { here: 3, graph: 5, beyond: BEYOND_CHIP })
              ),
            }
          ),
        ],
      },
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
            "rounded-md",
            "10px",
            "--radius-md",
            {
              line: retrySite(RADIUS),
              every: refused(
                "kit-joins",
                tuneWords.kitJoins("Button", "rounded-md"),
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
          part("all", ["all"], "type-label", "13px", "--type-label", {
            line: retrySite(TYPE),
            every: xsEvery(TYPE),
          }),
        ],
      },
      {
        property: "color",
        steps: INK,
        parts: [
          part(
            "all",
            ["all"],
            "text-ink-strong",
            "var(--color-ink-strong)",
            "--color-ink-strong",
            {
              line: retrySite(INK),
              every: xsEvery(INK),
            }
          ),
        ],
      },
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
      to: "max-phone:rounded-md",
      scope: "line",
    },
  ],
  refused: [],
};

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
        return step
          ? { ...one, step: step.token, value: step.value, off: null }
          : one;
      }),
    })),
  };
}
