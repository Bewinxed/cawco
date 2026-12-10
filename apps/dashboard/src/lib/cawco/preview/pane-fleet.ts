/**
 * What an artifact's pane (PreviewPane and what it draws: the pins, the
 * artifact menu, a page's place picker) reads of the fleet, and the two
 * stores that serve it: the fleet store beside a conversation
 * (fleet-pane.svelte.ts, set by the app's layout), and an artifact's own
 * tab's one-session socket (artifact-session.svelte.ts, set by that tab).
 * The pane is the same component in both; it reads the store its tree set.
 */

import type { ListedBrowser } from "@cawco/core/browser";
import type { PreviewFrame } from "@cawco/core/frames";
import { createContext } from "svelte";
import type { FolderReader } from "#lib/components/features/DirectoryPicker.svelte";
import type { PageThumbnail } from "./wire";

/** A session's panel as the pane holds it: the hub's frame, and what the page told the pane. */
export type PanePreview = PreviewFrame & {
  /** The page's own title, as its overlay said. */
  title?: string;
  /** The page's capture in each scheme (PageThumb draws the reader's). */
  thumbnail?: PageThumbnail;
  /** The revision the thumbnail was taken of. */
  thumbnailRevision?: string;
  /** A transcript card that shows the thumbnail is on screen (ToolGroup): the pane takes one. */
  thumbnailWanted?: boolean;
};

/** The session that made the artifact: what names it, where it runs, its project. */
export interface PaneSession {
  cwd: string;
  id: string;
  machineId: string;
  projectId?: string | null;
  title?: string | null;
}

export interface PaneMachine {
  hostname: string;
  machineId: string;
  online: boolean;
  os: string;
}

/** An open question an agent asks on an artifact's elements (core element-asks.ts), as its ask parks. */
export interface PaneQuestion {
  input: Record<string, unknown>;
  instanceId: string;
  raisedAt?: number;
  requestId: string;
}

export interface PaneFleet {
  /** His picks on question `question`, by each of its questions' text, sent as his answer. */
  answerQuestion: (
    question: PaneQuestion,
    answers: Record<string, string>
  ) => void;
  /**
   * The browser the session's panel shows (its browser artifact's key, on
   * the session's machine), as the hub lists it; null while the panel shows
   * no browser, or its machine has reported none for that key.
   */
  browser: (instanceId: string) => ListedBrowser | null;
  /** Closes the session's panel in this tab alone (closed-here.ts). */
  closePreview: (instanceId: string) => void;
  /**
   * The session's own composer beside the pane, where an empty state's ask
   * goes unsent (empty-asks.ts): its agent by name and the ask; undefined
   * where none stands beside it (an artifact's own tab, which holds none of
   * the conversation's code). Absent from a fleet with no composers.
   */
  composer?: (
    instanceId: string
  ) => { agent: string; ask: (words: string) => void } | undefined;
  /** A machine's folders, for a page's place picker. */
  readonly folders: FolderReader;
  /** Every machine of the fleet. */
  readonly machines: readonly PaneMachine[];
  /** The session's panel; the pane writes the page's title and capture onto it. */
  preview: (instanceId: string) => PanePreview | undefined;
  /** The open questions agents ask on artifact `artifactId`'s elements (`artifact_ask`). */
  questions: (artifactId: string) => readonly PaneQuestion[];
  session: (instanceId: string) => PaneSession | undefined;
  /** The session's conversation, where a page that can't come back is asked for by hand. */
  sessionHref: (instanceId: string) => string;
  /** The session is in a turn: a pin its last send carried is live. */
  working: (instanceId: string) => boolean;
}

export const [paneFleet, setPaneFleet] = createContext<PaneFleet>();
