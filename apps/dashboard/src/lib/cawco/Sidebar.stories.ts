/**
 * The app's sidebar as it ships (Component Story Format 3, live
 * components), mounted in the real Shell (sidebar-live) and fed a
 * fleet shaped like the product's through the stores it reads
 * (sidebar-fixture.ts): four projects, three machines with one away, a
 * session in every state the rail draws, delegates under the open one, and
 * older sessions. The design board draws the first two frames as its
 * Sidebar section, each once, at the width and in the scheme the graph's
 * selectors set. The others stand a fleet with a long past
 * (older-fleet-fixture.ts), each in its own copy of the stores.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import SidebarLive from "./sidebar-live.svelte";
import { sidebarTranscript } from "./sidebar-transcript";

export default {
  title: "App/Sidebar",
  component: SidebarLive,
  args: { away: false },
  // The real Shell at a desk's width, so the rail stands at its own width
  // beside the page, as ShellParts draws it.
  parameters: { viewport: 1440 },
  // The hub reached (hub/hub-fixture.ts): it takes every command and answers no control, so the rail reads its rows as live; and a short transcript for the conversation beside it.
  async beforeEach() {
    await standHub({ http: [sidebarTranscript] });
  },
};

/** The sidebar, one conversation open and one asking for me: the rail on a desk, the sheet opened over the page on a phone. */
export const Open = {};

/** I put the sidebar away: its toggle waits in the corner. */
export const PutAway = { args: { away: true } };

/** A long past: Older says what it holds, and opens to its projects, folded, six sessions each and its own grouping. */
export const Older = {
  async beforeEach() {
    const { standOlderFleet } = await import("./older-fleet-fixture");
    standOlderFleet();
  },
};

/** The same past with five projects in two areas, the rest under No area. */
export const OlderWithAreas = {
  async beforeEach() {
    const { standOlderFleet } = await import("./older-fleet-fixture");
    standOlderFleet({ areas: true });
  },
};

/** Projects and Machines folded under Recent, whose Older is folded too. */
export const NamesFolded = {
  async beforeEach() {
    const fleet = await import("./older-fleet-fixture");
    fleet.standOlderFleet();
    fleet.foldParts("projects", "machines");
  },
};

/** Recent, Projects and Machines all folded to their names. */
export const AllFolded = {
  async beforeEach() {
    const fleet = await import("./older-fleet-fixture");
    fleet.standOlderFleet();
    fleet.foldParts("recent", "projects", "machines");
  },
};

/** One session directs four of mine and three delegates: all of them stand under it. */
export const Directing = {
  async beforeEach() {
    const { standAdoptedFleet } = await import("./adopted-fleet-fixture");
    standAdoptedFleet();
  },
};

/** The same session folded: its mark says one of them needs me. */
export const DirectingFolded = {
  async beforeEach() {
    const { standAdoptedFleet } = await import("./adopted-fleet-fixture");
    standAdoptedFleet({ folded: true });
  },
};
