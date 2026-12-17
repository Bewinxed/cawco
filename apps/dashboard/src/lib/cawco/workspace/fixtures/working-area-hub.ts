/**
 * The hub the working area's states file stands on (hub/hub-fixture.ts),
 * met at the network's edge: the panel's frame is the page's own origin, so
 * its reach check and its pass are answered here; the pane's comments
 * socket answers y-websocket's first sync with the six comments on the ask
 * in the composer; any other read of the hub stays in flight, so what a
 * pane already shows from the stores stands.
 */

import { type Pin, writePin } from "@cawco/core/comments/model";
import {
  PREVIEW_ENTER_PATH,
  PREVIEW_PING_PATH,
} from "@cawco/core/preview/routes";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type WebSocketHandler, ws } from "msw";
import { Doc, encodeStateAsUpdate } from "yjs";
import { letGoOnClose, type StoryHub } from "#lib/cawco/hub/hub-fixture.js";
import { hub } from "#lib/platform/hub.js";

const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

/** A person's comment on the ask in the composer, and what came back. */
const pin = (
  number: number,
  title: string,
  said: string,
  minutes: number,
  replies: { text: string; asks?: true }[] = [],
  resolved?: "person" | "agent"
): Pin =>
  ({
    id: `working-area-pin-${number}`,
    number,
    kind: "comment",
    by: "person",
    at: ago(minutes),
    sentAt: ago(minutes),
    title,
    anchor: { selector: `[data-pin="${number}"]`, source: null, text: title },
    elements: [],
    ...(resolved ? { resolvedAt: ago(minutes - 6), resolvedBy: resolved } : {}),
    thread: [
      { id: `said-${number}`, by: "person", text: said, at: ago(minutes) },
      ...replies.map((reply, n) => ({
        id: `reply-${number}-${n}`,
        by: "agent" as const,
        at: ago(minutes - 2 - n),
        ...reply,
      })),
    ],
  }) as unknown as Pin;

/** The comments on the ask: one waiting on him, three open, two resolved. */
const PINS = [
  pin(
    6,
    "Allow once",
    "Should Allow once be the one that stands out? I almost always want this.",
    9,
    [
      {
        text: "It can be. Allow once filled and Always allow quiet would make the safe choice the easy one, but Always allow then reads as secondary on every ask. Which do you want?",
        asks: true,
      },
    ]
  ),
  pin(
    5,
    "bun run --cwd apps/dashboard build",
    "The command wraps to two lines at phone width and the flag splits from its value.",
    14
  ),
  pin(
    4,
    "Build the dashboard to check the new panel compiles",
    "This description repeats what the command says. Can it go?",
    22,
    [
      {
        text: "It comes from the agent's own words for the call, so it says why, not what. I kept it and set it in the muted ink under the command.",
      },
    ]
  ),
  pin(
    3,
    "Caw in cockpit",
    "Who's asking should be the first thing I read, not the last.",
    31,
    [
      {
        text: "Moved it to the top line, before the tool.",
      },
    ]
  ),
  pin(
    2,
    "Deny",
    "Deny needs a way to say why, otherwise the agent just tries again.",
    48,
    [
      {
        text: "Deny now opens a line to say why, and the reason goes back with the refusal.",
      },
    ],
    "agent"
  ),
  pin(
    1,
    "Reconnecting…",
    "The wait line jumps when the hub comes back.",
    70,
    [{ text: "It holds its height now and cross-fades." }],
    "person"
  ),
];

/** y-websocket's sync step 2 carrying the comments above, answered to each sync step 1. */
const SEEDED_SYNC = (() => {
  const doc = new Doc();
  for (const one of PINS) {
    writePin(doc, one);
  }
  const update = encodeStateAsUpdate(doc);
  // The update's length as lib0's var-uint: seven bits a byte, low first,
  // the top bit saying another byte follows.
  const length: number[] = [];
  let rest = update.length;
  while (rest >= 128) {
    length.push((rest % 128) + 128);
    rest = Math.floor(rest / 128);
  }
  length.push(rest);
  return new Uint8Array([0, 1, ...length, ...update]);
})();

/** A frame's bytes as y-websocket sent them; null for words. */
const bytesOf = (data: unknown): Uint8Array | null => {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : null;
};

/** An artifact's comments socket, as the pane dials it. */
const COMMENTS_SOCKET = /\/ws\/artifact\//u;

/** The pane's comments socket, made once: a link keeps its listeners on the page for good. Each sync step 1 is answered with the comments' sync step 2. */
let comments: WebSocketHandler | undefined;
const commentsSocket = (): WebSocketHandler => {
  comments ??= ws
    .link(COMMENTS_SOCKET)
    .addEventListener("connection", ({ client }) => {
      letGoOnClose(client);
      client.addEventListener("message", (event) => {
        const said = bytesOf(event.data);
        if (said?.[0] === 0 && said[1] === 0) {
          client.send(SEEDED_SYNC.slice());
        }
      });
    });
  return comments;
};

/** The working area's hub: the frame's reach and pass, the comments, every other read in flight. */
export const workingAreaHub = (): StoryHub => ({
  http: [
    http.all(`*${PREVIEW_PING_PATH}`, () => new HttpResponse("ok")),
    http.all(`*${PREVIEW_ENTER_PATH}`, () => new HttpResponse("ok")),
    http.post(`*${hubPath(hub.api["preview-ticket"])}`, () =>
      HttpResponse.json({ ticket: "working-area" })
    ),
    // Placeholder data: what a pane would read of the hub is seeded in the
    // stores, so a read of it stays in flight, and what the pane shows stands.
    http.all("*/api/*", () => new Promise<never>(() => undefined)),
  ],
  sockets: [commentsSocket()],
});
