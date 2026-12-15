/**
 * The return's recap line in a session's transcript (Component Story Format
 * 3, the live component): what moved of its records while the person was
 * away, built as the transcript builds it (core transcript-rules.ts
 * `RETURN_RECAP` over the stored recap), with its Catch me up button until
 * pressed, and once used, the line alone.
 */
import { RETURN_RECAP } from "@cawco/core/harness";
import type { ReturnRecap } from "@cawco/core/return-recap";
import { returnRecapWords } from "@cawco/core/words/return-recap";
import type { Message } from "../types";
import ReturnRecapFrame from "./return-recap-frame.svelte";

const BACK = Date.parse("2026-12-15T09:12:00Z");

/** `recap` as the transcript draws it, under its line's id on the session's row. */
const said = (recap: ReturnRecap): { message: Message } => ({
  message: {
    id: `recap-${recap.back}`,
    instanceId: "session",
    type: "ui.system_note",
    content: returnRecapWords.detail(recap),
    metadata: {
      subtype: RETURN_RECAP,
      noteKind: returnRecapWords.noteKind,
      noteTitle: returnRecapWords.title(recap),
      recapLine: `recap-${recap.back}`,
      ...(recap.woke ? { recapWoke: recap.woke } : {}),
    },
  },
});

const LANDED: ReturnRecap = {
  since: BACK - 3 * 60 * 60 * 1000,
  back: BACK,
  waiting: [],
  moved: [],
  landed: [
    {
      work: "[Keep the board's scroll after a reconnect](cawco:session/c3f41446)",
      commit: "4f9c2e1a7b3d5e6f8091a2b3c4d5e6f708192a3b",
      headline:
        "The board keeps its place when the socket drops and comes back.",
    },
  ],
};

export default {
  title: "Transcript/Return recap",
  component: ReturnRecapFrame,
  args: said(LANDED),
};

/** Back after three hours: one delegate landed, the button offered. */
export const Offered = {};

/** Something waits on him, tasks moved and work landed, opened. */
export const OfferedOpen = {
  args: {
    open: true,
    ...said({
      ...LANDED,
      waiting: [
        "[Pick the release channel for the iOS build](cawco:ask/ask_054fa01b)",
      ],
      moved: [
        {
          task: "[Check the migration on a copy of the real database](cawco:task/cawco-dev/tsk-41)",
          from: "doing",
          to: "review",
        },
        {
          task: "[The rail shows the wrong title after a rename](cawco:task/cawco-dev/tsk-44)",
          from: "todo",
          to: "doing",
        },
      ],
    }),
  },
};

/** Pressed and answered: the line alone. */
export const Used = {
  args: said({ ...LANDED, woke: "e4ad17c6-c4bb-4e40-9331-f00c9c3a5278" }),
};
