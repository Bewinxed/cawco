/**
 * The app's sidebar as it ships (Component Story Format 3, live
 * components), mounted whole in the shell's corner (sidebar-live) and fed a
 * fleet shaped like the product's through the stores it reads
 * (sidebar-fixture.ts): four projects, three machines with one away, a
 * session in every state the rail draws, delegates under the open one, and
 * older sessions. The design board draws these frames as its Sidebar
 * section, light beside dark.
 */
import SidebarLive from "./sidebar-live.svelte";

export default {
  title: "App/Sidebar",
  component: SidebarLive,
  args: { at: "desk" },
};

/** The sidebar on a desk, one conversation open and one asking for me. */
export const Desk = {};

/** I put the sidebar away: its toggle waits in the corner. */
export const PutAway = { args: { at: "away" } };

/** On my phone, the sidebar open over the page. */
export const PhoneSheet = { args: { at: "sheet" } };
