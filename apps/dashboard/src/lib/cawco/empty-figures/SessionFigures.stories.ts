/**
 * A session's panel empties, each with its figure and its surface's own
 * words (Component Story Format 3, live components): the kit's EmptyState
 * in a pane of its own (EmptyFigureFrame).
 */
import { commonWords } from "@cawco/core/words/common";
import EmptyFigureFrame from "./fixtures/EmptyFigureFrame.svelte";

export default {
  title: "Kit/Empty state figures/A session",
  component: EmptyFigureFrame,
  args: {
    scene: "transcript",
    title: "No messages yet",
    line: "/ lists commands. @ names a machine or session.",
    act: "Ask Claude Code to start",
  },
};

/** A session with nothing said yet. */
export const Transcript = {};

/** A transcript the hub couldn't read. */
export const TranscriptUnread = {
  args: {
    scene: "transcript-unread",
    title: "This transcript couldn't be read",
    line: "The machine refused the read (403). Check the hub log if it keeps failing.",
    act: undefined,
    way: "retry",
  },
};

/** A session whose machine is offline. */
export const MachineOffline = {
  args: {
    scene: "session-offline",
    title: "This machine is offline",
    line: "nixbox stopped answering (timeout).",
    act: undefined,
    way: "retry",
  },
};

/** A session no machine has. */
export const SessionMissing = {
  args: {
    scene: "session-missing",
    title: "This session isn't reachable",
    line: "No online machine has 5a167bde. It may be on an offline machine or deleted.",
    act: "Back to the fleet",
  },
};

/** Caw's panel before a conversation starts. */
export const Conversation = {
  args: {
    scene: "conversation",
    title: "What’s next for Launch?",
    line: undefined,
    act: "Draft the launch checklist",
  },
};

/** A session's files, none yet. */
export const Files = {
  args: {
    scene: "files",
    title: "No files yet",
    line: "Pages, canvases, previews, and shared files appear here.",
    act: "Ask Claude Code for a page",
  },
};

/** Sessions to open, none named. */
export const Sessions = {
  args: {
    scene: "sessions",
    title: "No sessions running",
    line: "Your sessions will land here.",
    act: commonWords.newSession,
  },
};
