/**
 * The conversation beside the sidebar in its states file: the hub's answer
 * to a transcript read, the same short exchange for whichever session the
 * page opens.
 */
import type {
  TranscriptBlock,
  TranscriptPage,
} from "@cawco/core/transcript-types";
import { HttpResponse, http } from "msw";

const SAID: [type: "user" | "assistant", minutes: number, content: string][] = [
  [
    "user",
    14,
    "The sidebar runs too long once a project has a few weeks of sessions. Can you find out what makes it grow?",
  ],
  [
    "assistant",
    12,
    "Every project under Older opens at once and lists all of its sessions. With twelve projects that is about 170 rows, so Projects ends up six screens down.",
  ],
  ["user", 9, "Fold them, and show six sessions a project."],
  [
    "assistant",
    6,
    "Each project in Older now starts folded and says how many sessions it holds. Opened, it lists six, and the rest scroll in a box under them.\n\nA session that is working or waiting on you is always one of the six.",
  ],
];

const pageOf = (instanceId: string): TranscriptPage => ({
  blocks: SAID.map(([type, minutes, content], at): TranscriptBlock => ({
    id: `${instanceId}:${at}`,
    instanceId,
    type,
    content,
    timestamp: new Date(Date.now() - minutes * 60_000).toISOString(),
  })),
  branches: [],
  cursor: null,
  where: {
    cwd: "/srv/cockpit",
    harness: "claude",
    machineId: "m-build-box",
    sessionKey: instanceId,
  },
});

export const sidebarTranscript = http.get(
  "*/api/instances/:id/transcript",
  ({ params }) => HttpResponse.json(pageOf(String(params.id)))
);
