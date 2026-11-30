/**
 * The kit's Drawer (Component Story Format 3, live components) in a frame of
 * its own (drawer-fixture): the phone's bottom sheet open at its head. The
 * meta's args are every story's.
 */
import { IconFolder, IconLaptop, IconServer } from "#lib/icons.js";
import DrawerFixture from "./drawer-fixture.svelte";

export default {
  title: "Kit/Drawer",
  component: DrawerFixture,
  args: {
    title: "Move this session",
    rows: [
      { label: "To studio-mac", icon: IconLaptop },
      { label: "To nimbus-build-02", icon: IconServer },
      { label: "To a new workspace", icon: IconFolder },
    ],
    height: 300,
  },
  parameters: { viewport: "phone" },
};

/** Open, asking where a session moves. */
export const Open = {};
