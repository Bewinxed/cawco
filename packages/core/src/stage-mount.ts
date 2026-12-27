/**
 * What a decision page calls of a design graph's build to draw a story in
 * its own document: the `mountStory` its file {@link BuiltForPage.mount}
 * (stage-build.ts) exports, written by agent stage-host canvas/mount.ts.
 */
import type { Scheme } from "./stage";

interface PageStoryAsk {
  /** The function a story that answers its design's pick is handed as its `answer`; none for any other. */
  answer?: ((value: unknown) => void) | undefined;
  /** The args a direction sets, over the story's own. */
  args?: Readonly<Record<string, unknown>> | undefined;
  /** The page draws other things beside it: no layer it opens grows its frame, and it takes its text from the page's body, whatever holds it. */
  beside: true;
  /** Hears what the story throws once it stands; one thrown as it mounts refuses the mount. */
  failed: (error: unknown) => void;
  /** Hears its drawing measured again. */
  holding: { measured: () => void };
  scheme: Scheme;
  /** `file:Story`. */
  story: string;
  /** The width its body is laid out at, px. */
  width: number;
}

/** A story standing in the element it was asked into. */
export interface PageStory {
  /** How wide it draws, px, as last measured. */
  across: () => number;
  /** Taken down, and what it seeded cleaned up. */
  unmount: () => Promise<void>;
  /** Drawn in `scheme` from now on. */
  wear: (scheme: Scheme) => void;
}

export type MountInPage = (
  into: HTMLElement,
  ask: PageStoryAsk
) => Promise<PageStory>;

/** Whether `error`, which refused a mount, is the story's play stopping (agent canvas/mount.ts `StoryRefused`, a class of the build's own). */
export const stoppedPlay = (error: unknown): boolean =>
  error instanceof Error && "kind" in error && error.kind === "play";
