/**
 * What an artifact's pane (PreviewPane and what it draws: the pins, the
 * artifact menu, a page's place picker) reads of the fleet, and the two
 * stores that serve it: the fleet store beside a conversation
 * (fleet-pane.svelte.ts, set by the app's layout), and the one-session
 * socket a pane that stands outside a conversation follows
 * (artifact-session.svelte.ts: a task's stage, an artifact's own tab at
 * `/preview/<id>`). The pane is the same component in each; it reads the
 * store its tree set, and imports no store itself.
 */

import type { ListedBrowser } from "@cawco/core/browser";
import type { ChangingQuestion } from "@cawco/core/changing";
import type { Pin } from "@cawco/core/comments/model";
import type { PreviewFrame } from "@cawco/core/frames";
import type { ReferenceFace } from "@cawco/core/reference-faces";
import { createContext } from "svelte";
import type { FolderReader } from "#lib/components/features/DirectoryPicker.svelte";
import type { PinQuestions } from "../transcript/ask-cards";
import type { PageThumbnail } from "./wire";

/** A session's panel as the pane holds it: the hub's frame, and what the page told the pane. */
export type PanePreview = PreviewFrame & {
  /** The artifact the person pressed, before the hub has said its frame: it names no source, origin or revision yet (stores/previews.svelte.ts `openingIn`). */
  opening?: true;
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

/** How a framed page's links read and open (frame-links.svelte.ts), as the pane's host has them. */
export interface PaneLinks {
  /**
   * Each reference's face as the host reads it, loaded once a page names
   * one; absent where the host reads none (an artifact's own tab), where
   * the page draws each reference as its written words.
   */
  faces?: () => Promise<(href: string) => ReferenceFace | null>;
  /** The page's press on reference `href`, from `here`'s panel, beside the conversation `beside` names: the refusal's words, or null once it opened. */
  follow: (
    href: string,
    here: string | undefined,
    beside: string | null | undefined
  ) => Promise<string | null>;
  /** The page's press on artifact `artifactId`, which one of its pieces shows, from `here`'s panel: the refusal's words, or null once it opened. */
  openArtifact: (
    artifactId: string,
    here: string | undefined
  ) => Promise<string | null>;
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
  /**
   * A browser's view (BrowserView), loaded where a browser is shown: its
   * stream and its passkey relay come through the app's socket. Absent
   * where none is loaded (an artifact's own tab, which opens no browser).
   */
  browserView?: () => Promise<typeof import("./BrowserView.svelte")>;
  /**
   * Artifact `artifactId` is being worked on, a question asked of it waiting
   * for that (core changing.ts): its state, and what brings that question up where a
   * conversation asked it; null while it isn't. Absent where no fleet store
   * is loaded.
   */
  changing?: (artifactId: string) => {
    of: Pick<ChangingQuestion, "state" | "until">;
    showQuestion?: () => void;
  } | null;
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
  /**
   * The page holds the app's conversations, whose composers take a canvas
   * back from the panel (Undock, Done: canvas/stage.svelte.ts `handBack`);
   * false in an artifact's own tab, which holds none.
   */
  readonly composers: boolean;
  /**
   * The foot of a project's decision page in a phone's sheet
   * (decisions/DecisionFoot), where it has an act to do. Absent where no
   * fleet store is loaded (an artifact's own tab, which is no sheet).
   */
  decisionFoot?: () => Promise<
    typeof import("../decisions/DecisionFoot.svelte")
  >;
  /** A machine's folders, for a page's place picker. */
  readonly folders: FolderReader;
  /** How a framed page's links read and open. */
  readonly links: PaneLinks;
  /** Every machine of the fleet. */
  readonly machines: readonly PaneMachine[];
  /** The session's panel; the pane writes the page's title and capture onto it. */
  preview: (instanceId: string) => PanePreview | undefined;
  /** The open questions agents ask on artifact `artifactId`'s elements (`artifact_ask`). */
  questions: (artifactId: string) => readonly PaneQuestion[];
  session: (instanceId: string) => PaneSession | undefined;
  /** The session's conversation, where a page that can't come back is asked for by hand. */
  sessionHref: (instanceId: string) => string;
  /**
   * The open questions an agent's replies in `pin`'s thread carry, and the
   * card that answers them (pin-questions.ts): the fleet store's asks.
   * Absent where no fleet store is loaded (an artifact's own tab), where a
   * reply in the thread answers one in words.
   */
  threadQuestions?: (pin: Pin) => PinQuestions;
  /**
   * The switch that wakes a project's Caw (project/CawWake), where a comment
   * waits on him. Absent where no fleet store is loaded (an artifact's own
   * tab), where the comment says what it waits for alone.
   */
  wakeCaw?: () => Promise<typeof import("../project/CawWake.svelte")>;
  /** The session is in a turn: a pin its last send carried is live. */
  working: (instanceId: string) => boolean;
}

export const [paneFleet, setPaneFleet] = createContext<PaneFleet>();
