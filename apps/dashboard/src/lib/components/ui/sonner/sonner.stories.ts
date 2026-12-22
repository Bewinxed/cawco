/**
 * The kit's Toaster (Component Story Format 3, live components) in a frame
 * of its own (sonner-frame): a toast with its undo, two stacked, and each
 * status's toast, every one led by a tile holding an icon of what it is
 * about. The meta's args are every story's; a story's own args are what it
 * changes.
 */
import { machineIcon } from "#lib/components/ui/machine-row/index.js";
import { IconArchive, IconCopy, IconFileCode } from "#lib/icons.js";
import SonnerFrame from "./sonner-frame.svelte";

export default {
  title: "Kit/Toast",
  component: SonnerFrame,
  args: {
    toasts: [
      {
        words: "Archived “Fix tray chip overflow”",
        action: "Undo",
        icon: IconArchive,
      },
    ],
    height: 140,
  },
};

/** One toast, with its undo. */
export const WithUndo = {};

/** Two toasts stacked, one saying a machine joined, led by the machine. */
export const Stacked = {
  args: {
    toasts: [
      {
        words: "studio-mac joined the fleet",
        line: "It runs macOS 16 and the latest daemon.",
        status: "success",
        icon: machineIcon("darwin"),
      },
      { words: "Copied the pairing command", icon: IconCopy },
    ],
    height: 220,
  },
};

/** Each status's toast, its tile in the status's tone round the icon of
    what it is about. */
export const Statuses = {
  args: {
    toasts: [
      {
        words: "build-box joined the fleet",
        status: "success",
        icon: machineIcon("linux"),
      },
      {
        words: "cloud-runner updates its daemon",
        status: "info",
        icon: machineIcon("linux"),
      },
      {
        words: "nimbus-build-02 is low on disk",
        status: "warning",
        icon: machineIcon("linux"),
      },
      {
        words: "Couldn't save sonner.svelte",
        status: "error",
        icon: IconFileCode,
      },
    ],
    height: 340,
  },
};

/** Words too long to stand beside the action take the whole width, the action under them. */
export const LongWords = {
  args: {
    toasts: [
      {
        words:
          "Forgot Whiffle dashboard and its landing page redesign for spring.",
        action: "Bring back",
      },
      { words: "Deleted “release-notes”.", action: "Undo" },
    ],
    height: 220,
  },
};
