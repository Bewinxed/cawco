/**
 * What a conversation's pane root is handed, the same on the server that
 * draws it and in the browser that hydrates it (PaneLeaf, PaneHost): a root
 * whose first render differs from the server's does not hydrate.
 */
import type { ComponentProps } from "svelte";
import { reportError } from "#lib/platform/error-report.js";
import type SessionPane from "../SessionPane.svelte";
import type { ServerTail } from "../stores/transcript-reads.svelte";
import type { PaneFront } from "./dock.svelte";
import { warm } from "./warm.svelte";
import { contextOf } from "./workspace.svelte";

export type PaneProps = ComponentProps<typeof SessionPane>;

/** The box a pane stands in: a flex item of whichever slot it is docked in, the slot being its whole box. */
export const PANE_BOX = "flex min-h-0 min-w-0 flex-auto";

/** The name of the box the server draws a conversation's pane in. */
export const paneKey = (id: string): string => `pane:${id}`;

/**
 * The pane's props, read live: how its group holds it (`front`), where it
 * runs, and the first screen the server read for it (`tail`). Until the
 * pane is live on the server's nodes (`held`) it is not the focused pane,
 * as the server drew it: the server has no keyboard to give it.
 */
export function paneProps(
  id: string,
  read: {
    front: () => PaneFront | undefined;
    held: () => boolean;
    tail: () => ServerTail | null;
  }
): PaneProps {
  return {
    viewId: id,
    get active() {
      return read.front()?.active ?? false;
    },
    get browsing() {
      return contextOf(id)?.machine ?? null;
    },
    get browsingCwd() {
      return contextOf(id)?.cwd ?? "";
    },
    get browsingHarness() {
      return contextOf(id)?.harness;
    },
    get focused() {
      return !read.held() && (read.front()?.focused ?? false);
    },
    get reached() {
      return warm.aheadOf() === id;
    },
    get seen() {
      return read.front()?.seen ?? false;
    },
    get serverTail() {
      return read.tail();
    },
    get visible() {
      return read.front()?.shown ?? false;
    },
  };
}

/** A served region that did not hydrate (served-root `takeRoot`): a defect, said in the console and the hub's log. */
export function regionFailed(error: unknown, about: string): void {
  console.error(about, error);
  reportError(error, { about });
}
