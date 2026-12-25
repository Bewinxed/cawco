/**
 * The core kit components the board presents, each read from its states file
 * beside the component (`lib/components/ui`), and the product's pieces built
 * on the kit that the owner judges with it (a reply's Pick, from its own
 * states file in `lib/cawco`). States are written once in their stories file
 * so the board and the design graph draw the same thing.
 */
import { type NamedStory, shownName } from "@cawco/core/stage-graph";
import type { Component } from "svelte";

/**
 * A story's decorator (CSF 3, as the stage reads it): the component it
 * nests the story in and that component's props.
 */
type Decorator = () => {
  Component: Component<Record<string, unknown>>;
  props?: Record<string, unknown>;
};

/** A story as a states file writes it (CSF 3): what the board reads of it. */
interface Story {
  args?: Record<string, unknown>;
  component?: Component<Record<string, unknown>>;
  decorators?: Decorator[];
  /** The name its file gives it, over its export's. */
  name?: string;
}

/** An export of a states file as the story it is. */
function storyOf(value: unknown): Story {
  return typeof value === "object" && value !== null ? value : {};
}

/** A states file's module: its meta and its stories. */
type StatesFile = Record<string, unknown> & {
  default: {
    args?: Record<string, unknown>;
    component: Component<Record<string, unknown>>;
    decorators?: Decorator[];
    title: string;
  };
};

const ROOT = "../";

/** Every kit states file, and the product's the board draws, as the stage loads it. */
const MODULES = import.meta.glob<StatesFile>(
  [
    "../components/ui/**/*.stories.ts",
    "../cawco/transcript/InlineBlock.stories.ts",
    "../cawco/empty-figures/*.stories.ts",
    "../cawco/Sidebar.stories.ts",
    "../cawco/RailSheet.stories.ts",
    "../cawco/transcript/Prompt.stories.ts",
    "../cawco/workspace/SessionTabs.stories.ts",
    "../cawco/side/SidePane.stories.ts",
  ],
  { eager: true }
);
/** Every such states file's own text: its exports in declaration order. */
const SOURCES = import.meta.glob<string>(
  [
    "../components/ui/**/*.stories.ts",
    "../cawco/transcript/InlineBlock.stories.ts",
    "../cawco/empty-figures/*.stories.ts",
    "../cawco/Sidebar.stories.ts",
    "../cawco/RailSheet.stories.ts",
    "../cawco/transcript/Prompt.stories.ts",
    "../cawco/workspace/SessionTabs.stories.ts",
    "../cawco/side/SidePane.stories.ts",
  ],
  { eager: true, import: "default", query: "?raw" }
);

export interface Family {
  /** The component's states file, from lib (`components/ui/…` for the kit's). */
  file: string;
  /** Each frame takes its pane's full width (a dialog, sheet, or table). */
  fill?: boolean;
  /** Hover, focus and press are drawn beside its first story. */
  forced?: boolean;
  /** Subset of stories to draw when a file holds width-only twins. */
  pick?: string[];
  /** Takes a full row of the board. */
  wide?: boolean;
}

/** One frame of the board: a story, its component, its args and its decorators, outermost first. */
export interface Frame {
  args: Record<string, unknown>;
  component: Component<Record<string, unknown>>;
  decorators: Decorator[];
  label: string;
  name: string;
}

function statesOf(family: Family): { module: StatesFile; source: string } {
  const module = MODULES[`${ROOT}${family.file}`];
  if (!module) {
    throw new Error(`No states file at lib/${family.file}`);
  }
  return { module, source: SOURCES[`${ROOT}${family.file}`] ?? "" };
}

/** The frames of a states file, in the order it writes them. */
export function framesOf(family: Family): Frame[] {
  const { module, source } = statesOf(family);
  const meta = module.default;
  const at = (name: string) => source.indexOf(`export const ${name} `);
  const named: NamedStory[] = Object.entries(module)
    .filter(([name]) => name !== "default")
    .map(([name, value]) => ({ name, display: storyOf(value).name ?? null }));
  return Object.entries(module)
    .filter(([name]) => name !== "default")
    .filter(([name]) => !family.pick || family.pick.includes(name))
    .sort(([a], [b]) => at(a) - at(b))
    .map(([name, value]) => {
      const story = storyOf(value);
      return {
        name,
        label: shownName({ name, display: story.name ?? null }, named),
        component: story.component ?? meta.component,
        args: { ...meta.args, ...story.args },
        // The meta's wrap the story's, as the stage nests them.
        decorators: [...(meta.decorators ?? []), ...(story.decorators ?? [])],
      };
    });
}

/** The component's name, the states file's title past its group. */
export function titleOf(family: Family): string {
  const { title } = statesOf(family).module.default;
  return title.slice(title.lastIndexOf("/") + 1);
}

/** The board's core component groups. */
export const GROUPS: { title: string; families: Family[] }[] = [
  {
    title: "Actions and navigation",
    families: [
      { file: "components/ui/button/button.stories.ts", forced: true },
      { file: "components/ui/link/link.stories.ts", forced: true },
      { file: "components/ui/act-row/act-row.stories.ts" },
      { file: "components/ui/toggle/toggle.stories.ts", forced: true },
      {
        file: "components/ui/toggle-group/toggle-group.stories.ts",
        forced: true,
      },
      {
        file: "components/ui/icon-toggle/icon-toggle.stories.ts",
        forced: true,
      },
      { file: "components/ui/tabs/tabs.stories.ts", forced: true },
    ],
  },
  {
    title: "Inputs and picks",
    families: [
      { file: "components/ui/input/input.stories.ts", forced: true },
      { file: "components/ui/input-group/input-group.stories.ts" },
      { file: "components/ui/textarea/textarea.stories.ts" },
      { file: "components/ui/checkbox/checkbox.stories.ts", forced: true },
      { file: "components/ui/switch/switch.stories.ts", forced: true },
      { file: "components/ui/select/select.stories.ts" },
      { file: "components/ui/option-group/option-group.stories.ts" },
      { file: "components/ui/option-group/option-words.stories.ts" },
    ],
  },
  {
    title: "Status and feedback",
    families: [
      { file: "components/ui/badge/badge.stories.ts" },
      { file: "components/ui/icon-tile/icon-tile.stories.ts" },
      { file: "components/ui/alert/alert.stories.ts" },
      { file: "components/ui/live-dot/live-dot.stories.ts" },
      { file: "components/ui/row/row-state-badge.stories.ts" },
      { file: "components/ui/agent-mark/agent-mark.stories.ts", wide: true },
      { file: "components/ui/spinner/spinner.stories.ts" },
      { file: "components/ui/progress/progress.stories.ts" },
      { file: "components/ui/skeleton/skeleton.stories.ts" },
      {
        file: "components/ui/sonner/sonner.stories.ts",
        wide: true,
        fill: true,
      },
      { file: "components/ui/empty/empty-state.stories.ts" },
      {
        file: "cawco/empty-figures/ProjectFigures.stories.ts",
        wide: true,
        fill: true,
      },
      {
        file: "cawco/empty-figures/SessionFigures.stories.ts",
        wide: true,
        fill: true,
      },
      {
        file: "cawco/empty-figures/ConfigureFigures.stories.ts",
        wide: true,
        fill: true,
      },
      {
        file: "cawco/empty-figures/FailureFigures.stories.ts",
        wide: true,
        fill: true,
      },
    ],
  },
  {
    title: "Surfaces and structure",
    families: [
      { file: "components/ui/elevated/elevated.stories.ts" },
      { file: "components/ui/ask-card/ask-card.stories.ts", wide: true },
      {
        file: "components/ui/bento/bento.stories.ts",
        wide: true,
        fill: true,
      },
      { file: "components/ui/well/well.stories.ts" },
      { file: "components/ui/screen-frame/screen-frame.stories.ts" },
      { file: "components/ui/popover/popover.stories.ts" },
      { file: "components/ui/dropdown-menu/dropdown-menu.stories.ts" },
      { file: "components/ui/tooltip/tooltip.stories.ts", fill: true },
      { file: "components/ui/command/command.stories.ts" },
      {
        file: "components/ui/dialog/dialog.stories.ts",
        wide: true,
        fill: true,
      },
      { file: "cawco/RailSheet.stories.ts", wide: true, fill: true },
      { file: "components/ui/drawer/drawer.stories.ts", fill: true },
      { file: "components/ui/table/table.stories.ts", wide: true, fill: true },
      { file: "components/ui/row/row.stories.ts", fill: true },
      { file: "components/ui/kbd/kbd.stories.ts" },
    ],
  },
  {
    title: "The app's sidebar",
    families: [
      {
        file: "cawco/Sidebar.stories.ts",
        // One Shell a page: its bar stands its tabs on the page's one pane
        // grid (workspace/grid-view), and the others stand a fleet of their
        // own in the page's stores.
        pick: ["Open"],
        wide: true,
        fill: true,
      },
    ],
  },
  {
    title: "Session tabs",
    families: [
      {
        file: "cawco/workspace/SessionTabs.stories.ts",
        wide: true,
        fill: true,
      },
    ],
  },
  {
    title: "The side panel",
    families: [
      { file: "cawco/side/SidePane.stories.ts", wide: true, fill: true },
    ],
  },
  {
    title: "The composer's question",
    families: [
      {
        file: "cawco/transcript/Prompt.stories.ts",
        pick: ["OneAndSeveral"],
      },
    ],
  },
  {
    title: "Picks in a reply",
    families: [
      {
        file: "components/ui/option-group/option-card.stories.ts",
        wide: true,
      },
      {
        file: "cawco/transcript/InlineBlock.stories.ts",
        wide: true,
        fill: true,
        pick: [
          "PickOpen",
          "PickBetweenDesigns",
          "PickBetweenPictures",
          "PickBetweenPicturesAnswered",
          "PickOfFourPictures",
          "PickOfFourPicturesAnswered",
          "DesignDirectionsPicked",
          "PickSeveral",
          "PickAnsweredHere",
          "PickAnsweredOnPhone",
          "PickAnsweredInWords",
          "PickDismissed",
          "PickWithdrawn",
          "PickFossil",
        ],
      },
    ],
  },
];
