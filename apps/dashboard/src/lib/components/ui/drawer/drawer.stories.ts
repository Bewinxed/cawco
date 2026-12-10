/**
 * The kit's Drawer (Component Story Format 3, live components) in a frame of
 * its own (drawer-fixture): the phone's bottom sheet open at its head,
 * holding what the app's message sheet holds (MessageSheet). The meta's args
 * are every story's.
 */
import { transcriptWords } from "@cawco/core/words/transcript";
import { IconCopy, IconFork, IconPenLine } from "#lib/icons.js";
import DrawerFixture from "./drawer-fixture.svelte";

const run = () => undefined;

export default {
  title: "Kit/Drawer",
  component: DrawerFixture,
  args: {
    title: transcriptWords.messageSheet,
    rows: [
      { label: transcriptWords.copyRow, icon: IconCopy, run },
      { label: transcriptWords.editRow, icon: IconPenLine, run },
      { label: transcriptWords.forkFromHere, icon: IconFork, run },
    ],
    height: 300,
  },
  parameters: { viewport: 390 },
};

/** Open from a message's handle, offering what a person can do with it. */
export const Open = {};
