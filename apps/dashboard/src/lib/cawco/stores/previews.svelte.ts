/**
 * Each session's preview as the hub keeps it (`preview` frames, and the
 * board's list of them), the artifact a press here is opening in one, the
 * shows this page brought forward, and the fleet's preview mode the board
 * carries.
 */

import type { FramePayload, PreviewFrame } from "@cawco/core/frames";
import type { PreviewSettings } from "@cawco/core/preview/routes";
import { SvelteMap } from "svelte/reactivity";
import { heardFrame } from "../heard";
import type { BoardFrame, FrameOf } from "../hub/frames";
import { closedHere, closeHere } from "../preview/closed-here";
import { LATE_MS } from "../preview/late";
import { boardState, servedBoard } from "./board.svelte";
import { equal } from "./same";

interface PreviewsState {
  previewRequests: Record<string, number>;

  /**
   * The fleet's preview mode, from the board: a switch moves every preview
   * origin, so a page loaded on its own (decisions PageFrame) loads again.
   */
  previewSettings: PreviewSettings | null;
  previews: Record<string, SessionPreview>;
}

type SessionPreview = Extract<FramePayload, { kind: "preview" }> & {
  /** What the person pressed, on its way: the panel stands on it, and the hub has not said its frame yet ({@link openingIn}). */
  opening?: true;
  title?: string;
  path?: string;
  /** The page's capture in each scheme (PageThumb draws the reader's). */
  thumbnail?: import("../preview/wire").PageThumbnail;
  /** The revision the thumbnail was taken of. */
  thumbnailRevision?: string;
  /** A transcript card that shows the thumbnail is on screen (ToolGroup): the pane takes one. */
  thumbnailWanted?: boolean;
};

export const previewsState = $state<PreviewsState>({
  previews: {},
  previewRequests: {},
  previewSettings: null,
});

/** A tab of a session's pane something brings forward. */
type PaneAsk = "files" | "preview";

/** An artifact the person pressed, on its way into a session's panel. */
interface Opening {
  /** The hub answered the show: the next show it says is the panel's. */
  answered: boolean;
  /** When it was pressed, ms epoch. */
  at: number;
  /** The person closed the panel on it: its show opens closed in this tab. */
  closed: boolean;
  id: string;
  project: string | undefined;
  /** What the hub last said the panel shows: what the panel goes back to if the show is refused. */
  under: SessionPreview | undefined;
}

/** Each session's opening, while one stands. */
const openings = new Map<string, Opening>();

/** Session `instanceId`'s panel back on what the hub last said of it, closed here where the person closed it on the opening. */
function putBack(instanceId: string, { closed, under }: Opening): void {
  if (!under) {
    delete previewsState.previews[instanceId];
    return;
  }
  if (closed && under.state === "open") {
    closeHere(instanceId, under.show);
  }
  previewsState.previews[instanceId] = closed
    ? { ...under, state: "closed" }
    : under;
}

/**
 * Session `instanceId`'s panel stands on `artifact` from this moment, while
 * the hub shows it: the hub names it in the panel only once its machine is
 * reached, seconds later, and the panel would show the artifact before it
 * meanwhile. Its frame from the hub takes the place; a later press takes the
 * panel over. `answered` lets the hub's next show in the panel stand,
 * whatever it is of; `undo` puts back what the hub last said, false when
 * the opening is no longer the panel's.
 */
export function openingIn(
  instanceId: string,
  artifact: PreviewFrame["artifact"],
  project?: string
): { answered: () => void; undo: () => boolean } {
  const standing = openings.get(instanceId);
  const under = standing ? standing.under : previewsStore.previews[instanceId];
  const opening: Opening = {
    answered: false,
    at: Date.now(),
    closed: false,
    id: artifact.id,
    project,
    under,
  };
  openings.set(instanceId, opening);
  previewsState.previews[instanceId] = {
    kind: "preview",
    instanceId,
    artifact,
    ...(under?.artifacts ? { artifacts: under.artifacts } : {}),
    ...(project ? { project } : {}),
    opening: true,
    revision: `opening:${artifact.id}`,
    show: `opening:${artifact.id}`,
    state: "open",
  };
  return {
    answered: () => {
      opening.answered = true;
    },
    undo: () => {
      if (openings.get(instanceId) !== opening) {
        return false;
      }
      openings.delete(instanceId);
      putBack(instanceId, opening);
      return true;
    },
  };
}

/** Whether session `instanceId`'s panel stands on a press the hub may still answer in good time: past that ({@link LATE_MS}) it is asked again. */
export const openingSoon = (instanceId: string): boolean =>
  Date.now() - (openings.get(instanceId)?.at ?? 0) < LATE_MS;

export function takePreview(frame: FrameOf<"preview">): void {
  heardFrame(`preview:${frame.instanceId}`);
  const opening = openings.get(frame.instanceId);
  const landed = frame.state === "open" && frame.artifact.id === opening?.id;
  if (landed && opening.closed) {
    closeHere(frame.instanceId, frame.show);
  }
  const previous = opening
    ? opening.under
    : previewsState.previews[frame.instanceId];
  const sameRevision = previous?.revision === frame.revision;
  // A show this tab closed stays closed here (closed-here.ts).
  const drawn = closedHere(frame.instanceId, frame);
  const next = {
    ...(sameRevision ? previous : {}),
    ...drawn,
    // The hub's word on whether it can be shown is each frame's whole: one
    // that says nothing of it takes the last one away (core
    // `PreviewFrame.unavailable`).
    unavailable: drawn.unavailable,
  };
  if (
    opening &&
    !landed &&
    !(opening.answered && frame.show !== opening.under?.show)
  ) {
    // What the panel showed moved on under the press: what a refusal goes back to.
    opening.under = next;
    return;
  }
  openings.delete(frame.instanceId);
  if (!equal(previewsState.previews[frame.instanceId], next)) {
    previewsState.previews[frame.instanceId] = next;
  }
  // The press brought its artifact forward already, and the person may have
  // moved to another tab since; a project's page the press didn't know for
  // one is brought forward now, for its project to draw it (ProjectPage).
  if (landed && opening.project === frame.project) {
    return;
  }
  // A show: one opened, or moved on, after the page's first read of the
  // fleet. What that read finds open was open before the page came, and is
  // no show to bring forward (ProjectConversation's Preview, ProjectPage's
  // Decisions, SideSheet's snap all follow `previewRequests`).
  if (
    boardState.liveRead &&
    drawn.state === "open" &&
    (previous?.state !== "open" || !sameRevision)
  ) {
    bringForward(frame.instanceId);
  }
}

/** The previews the board lists; one it no longer lists is closed. */
export function takeBoardPreviews(frame: BoardFrame): void {
  if (!frame.previews) {
    return;
  }
  const current = new Set(frame.previews.map((preview) => preview.instanceId));
  for (const [id, preview] of Object.entries(previewsState.previews)) {
    if (current.has(id)) {
      continue;
    }
    const opening = openings.get(id);
    if (opening) {
      opening.under = opening.under && { ...opening.under, state: "closed" };
    } else if (preview.state !== "closed") {
      heardFrame(`preview:${id}`);
      previewsState.previews[id] = { ...preview, state: "closed" };
    }
  }
  for (const preview of frame.previews) {
    takePreview(preview);
  }
}

/** The fleet's preview mode, as the board carries it. */
export function takePreviewSettings(frame: BoardFrame): void {
  if (
    frame.previewSettings &&
    !equal(previewsState.previewSettings, frame.previewSettings)
  ) {
    previewsState.previewSettings = frame.previewSettings;
  }
}

/**
 * Asks the session's preview to be brought into view: a phone's sheet comes
 * back to its middle snap from wherever the reader left it, Caw's panel comes
 * to Preview. Said for a show heard after the page's first read, and for a
 * card of it pressed ({@link revealPreview}); never for what was open as the
 * page came.
 */
function bringForward(instanceId: string): void {
  previewsState.previewRequests[instanceId] =
    (previewsState.previewRequests[instanceId] ?? 0) + 1;
  paneAsks.set(instanceId, "preview");
}

/** {@link bringForward}, for the person's own press: their preview stands over a card on the composer, where an agent's show waits under it. */
export function revealPreview(instanceId: string): void {
  notePress(instanceId);
  bringForward(instanceId);
}

/** The sessions whose side the person opened by a press their sheet has not taken yet (SideSheet). */
const presses = new Set<string>();

/** Notes the person's press that opens something beside session `instanceId`. */
export const notePress = (instanceId: string): void => {
  presses.add(instanceId);
};

/** Whether the person's press asked for what stands beside session `instanceId`, said once. */
export const takePress = (instanceId: string): boolean =>
  presses.delete(instanceId);

/** The tab of its pane each session was last asked for, until the pane comes forward on it. */
const paneAsks = new SvelteMap<string, PaneAsk>();

/**
 * Asks session `instanceId`'s pane for its Library: where an open the hub
 * refused is said, in place of the preview it was asked for.
 */
export function revealFiles(instanceId: string): void {
  paneAsks.set(instanceId, "files");
}

/**
 * The tab session `instanceId`'s pane is asked for, taken as answered here
 * once it is one of `tabs`, those with something in them; null when none is.
 * Kept for the page, not the pane: a press that opens a conversation asks
 * before its pane is built, and the pane answers as it comes.
 */
export function takePaneAsk(
  instanceId: string,
  tabs: readonly string[]
): PaneAsk | null {
  const asked = paneAsks.get(instanceId);
  if (!(asked && tabs.includes(asked))) {
    return null;
  }
  paneAsks.delete(instanceId);
  return asked;
}

/**
 * Closes the session's panel in this tab alone (closed-here.ts): every other
 * tab and device keeps it open, and the agent's next show opens it here
 * again.
 */
export function closePreview(instanceId: string): void {
  const previous = previewsState.previews[instanceId];
  if (previous?.state !== "open") {
    return;
  }
  const opening = openings.get(instanceId);
  if (opening) {
    opening.closed = true;
  } else {
    closeHere(instanceId, previous.show);
  }
  previewsState.previews[instanceId] = { ...previous, state: "closed" };
}

/**
 * The open previews this page's server read for its first paint (first-paint
 * `ServedBoard.previews`), by session, each as this tab draws it
 * (closed-here.ts), built once per board; null once the socket's first
 * board is in, which carries them itself.
 */
const servedByBoard = new WeakMap<
  readonly PreviewFrame[],
  Record<string, PreviewFrame>
>();
function servedPreviews(): Record<string, PreviewFrame> | null {
  const served = boardState.liveRead ? undefined : servedBoard()?.previews;
  if (!served) {
    return null;
  }
  let held = servedByBoard.get(served);
  if (!held) {
    held = Object.fromEntries(
      served.map((frame) => [
        frame.instanceId,
        closedHere(frame.instanceId, frame),
      ])
    );
    servedByBoard.set(served, held);
  }
  return held;
}

/** Each session's preview, the shows asked for since the page came, and the fleet's preview mode. */
export const previewsStore = {
  /**
   * Each session's preview as the hub last said it; until the socket's first
   * board, the ones the server read for the first paint beneath what a
   * session's own stream said since, so a conversation's panel stands open
   * from the first frame, on the server's HTML and the hydrated page alike.
   */
  get previews(): PreviewsState["previews"] {
    const served = servedPreviews();
    return served
      ? { ...served, ...previewsState.previews }
      : previewsState.previews;
  },
  get previewRequests() {
    return previewsState.previewRequests;
  },
  /** The fleet's preview mode, as the board last carried it; null before the first board. */
  get previewSettings(): PreviewSettings | null {
    return previewsState.previewSettings;
  },
};
