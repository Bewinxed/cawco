/**
 * The app's sidebar as it ships (Component Story Format 3, live
 * components), mounted in the real Shell (sidebar-live) and fed a
 * fleet shaped like the product's through the stores it reads
 * (sidebar-fixture.ts): four projects, three machines with one away, a
 * session in every state the rail draws, delegates under the open one, and
 * older sessions. The design board draws these frames as its Sidebar
 * section, each once, at the width and in the scheme the graph's selectors
 * set.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import SidebarLive from "./sidebar-live.svelte";

export default {
  title: "App/Sidebar",
  component: SidebarLive,
  args: { away: false },
  // The real Shell at a desk's width, so the rail stands at its own width
  // beside the page, as ShellParts draws it.
  parameters: { viewport: 1440 },
  // The hub reached (hub/hub-fixture.ts): it takes every command and answers no control, so the rail reads its rows as live.
  async beforeEach() {
    await standHub({});
  },
};

/** The sidebar, one conversation open and one asking for me: the rail on a desk, the sheet opened over the page on a phone. */
export const Open = {};

/** I put the sidebar away: its toggle waits in the corner. */
export const PutAway = { args: { away: true } };
