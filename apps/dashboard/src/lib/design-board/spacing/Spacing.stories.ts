/**
 * The spacing scale by relationship, judged on the product's own parts
 * (Component Story Format 3, live components): the composer grown into a
 * question and into a permission, the sidebar, a dialog, and a popover with a
 * list, each the part its own states file draws. No story sets `spacing`: the
 * design graph's two directions do, Today and the relationship scale.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import dialogStories from "#lib/components/ui/dialog/dialog.stories.js";
import DialogFrame from "#lib/components/ui/dialog/dialog-frame.svelte";
import popoverStories from "#lib/components/ui/popover/popover.stories.js";
import PopoverFrame from "#lib/components/ui/popover/popover-frame.svelte";
import AskPart from "../parts/ask-part.svelte";
import { partsHub } from "../parts/fleet";
import SidebarPart from "../parts/sidebar-part.svelte";
import SidebarFurther from "./sidebar-further.svelte";
import { withSpacingScale } from "./spacing-scale";

export default {
  title: "Foundations/Spacing",
  component: AskPart,
  decorators: [withSpacingScale],
  parameters: { viewport: 1440 },
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** Parks the parts' asks in the story's own runner, so they stand on no other part's page. */
async function parkAsks() {
  const { seedAsks } = await import("../parts/asks");
  seedAsks();
}

/** A question in the composer, each answer with its line. */
export const Question = { args: { kind: "question" }, beforeEach: parkAsks };

/** A tool asking to run, what it would send in boxes inside the card. */
export const Permission = { args: { kind: "mcp" }, beforeEach: parkAsks };

/** The rail on a desk, the sheet it opens as on a phone. */
const RAIL = { selector: ['[data-slot="rail"]', "[data-rail-sheet]"] };

/** The sidebar: my recent sessions under their projects. */
export const Sidebar = {
  component: SidebarPart,
  parameters: { crop: RAIL },
};

/** The sidebar further down: where Recent ends, then Projects and Machines. */
export const SidebarFurtherDown = {
  component: SidebarFurther,
  parameters: { crop: RAIL },
};

/** A dialog asking me to connect a machine. */
export const Dialog = { component: DialogFrame, args: dialogStories.args };

/** A popover open on its list. */
export const Popover = { component: PopoverFrame, args: popoverStories.args };
