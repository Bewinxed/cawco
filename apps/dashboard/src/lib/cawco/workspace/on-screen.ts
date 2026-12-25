/**
 * Whether the workspace is on screen: its conversations are drawn, not
 * parked under another page nor under the board (SessionSurface). What
 * stands in it, a tab's pane or a project page's panel, reads it to know the
 * person can see it. Context, so a surface that has no workspace over it (a
 * story, a stage) stands on screen.
 */
import { createContext } from "svelte";

const [getOnScreen, setOnScreen, hasOnScreen] = createContext<() => boolean>();

/** The workspace under this component is on screen while `on` says so. */
export const provideOnScreen = (on: () => boolean): void => {
  setOnScreen(on);
};

/** Whether the workspace this component stands in is on screen; read as it is made. */
export const workspaceOnScreen = (): (() => boolean) =>
  hasOnScreen() ? getOnScreen() : () => true;
