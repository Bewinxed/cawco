/**
 * What the conversation in front has besides its conversation, for the
 * session pane's graph (side-pane-live.svelte), as the hub and its machine
 * would answer it: the parts fleet's open session, "Move the sidebar onto
 * the kit's row grid and glyphs" (fleet.ts `SESSIONS.working`), the five
 * files its folder changed (change-fixture.ts), its pull
 * request and its checks, its plan, its three delegates and the three
 * artifacts it made (what its conversation carried is files-fixture's
 * `CARRIED`); and a quiet session's, one file changed and a plan under
 * way, nothing else yet.
 */
import { PICTURE_VIEW } from "@cawco/core/artifact-picture";
import type { SessionPlan } from "@cawco/core/plan";
import type {
  ArtifactSummary,
  ArtifactThumbnail,
  WorkItemSummary,
} from "@cawco/core/protocol";
import type { SessionPull } from "@cawco/core/session-pulls";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { hubPath } from "@cawco/hub/client";
import { HttpResponse, http, type RequestHandler } from "msw";
import { hub } from "#lib/platform/hub.js";
import measureDark from "./pictures/row-x-dark.png?url";
import measureLight from "./pictures/row-x-light.png?url";
import rowsDark from "./pictures/sidebar-rows-dark.png?url";
import rowsLight from "./pictures/sidebar-rows-light.png?url";
import sheet from "./pictures/sidebar-sheet.png?url";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();

const artifact = (
  id: string,
  kind: ArtifactSummary["kind"],
  title: string,
  age: number,
  more: Partial<ArtifactSummary> = {}
): ArtifactSummary => ({
  ask: "",
  createdAt: ago(age),
  does: kind === "page" ? "pick" : "judge",
  id,
  kind,
  madeBy: null,
  name: id,
  pending: null,
  promoted: null,
  sent: false,
  shownAt: null,
  thumbnail: null,
  title,
  updatedAt: ago(age),
  waiting: false,
  ...more,
});

/** A page's picture, drawn in both schemes at the hub's own size (core `PICTURE_VIEW`). */
const PAGE_PICTURE: ArtifactThumbnail = {
  at: "1",
  single: false,
  ...PICTURE_VIEW,
};

/** The artifacts it made, newest first, as the hub lists them (`listConversation`). */
export const ARTIFACTS: ArtifactSummary[] = [
  artifact(
    "ar-rows",
    "preview",
    "Sidebar rows on the kit's grid",
    18 * MINUTE_MS,
    {
      pending: {
        pending: [{ kind: "answers", answered: 0, asked: 1 }],
        raisedAt: now - 11 * MINUTE_MS,
      },
      thumbnail: PAGE_PICTURE,
      waiting: true,
    }
  ),
  artifact(
    "ar-measure",
    "page",
    "Row x before and after, at 1440",
    34 * MINUTE_MS,
    // Made by a delegate of the session (delegatesOf): its chip names it.
    { madeBy: "ds-wi-side-rows", thumbnail: PAGE_PICTURE }
  ),
  artifact("ar-sheet", "browser", "The sidebar sheet at 390px", HOUR_MS, {
    thumbnail: { at: "1", single: true, width: 390, height: 844 },
  }),
];

/** Each artifact's picture in each scheme, at the size the hub draws one (core `PICTURE_VIEW`), or the phone's screen a remote browser showed. */
const PICTURES: Record<string, Record<"dark" | "light", string>> = {
  "ar-rows": { light: rowsLight, dark: rowsDark },
  "ar-measure": { light: measureLight, dark: measureDark },
  "ar-sheet": { light: sheet, dark: sheet },
};

/** The hub's route an artifact's picture is served at, answered for each above. */
export const PICTURES_OF: RequestHandler[] = Object.entries(PICTURES).flatMap(
  ([artifactId, picture]) =>
    (["light", "dark"] as const).map((scheme) =>
      http.get(
        `*${hubPath(hub.api.artifacts({ artifact: artifactId }).thumbnail({ scheme }))}`,
        async () =>
          HttpResponse.arrayBuffer(
            await (await fetch(picture[scheme])).arrayBuffer(),
            { headers: { "content-type": "image/png" } }
          )
      )
    )
);

const step = (
  id: string,
  content: string,
  status: SessionPlan["steps"][number]["status"],
  depth = 0
): SessionPlan["steps"][number] => ({
  id: `note-${id}`,
  task: "",
  words: content,
  content,
  status,
  depth,
});

/** Its plan, as the hub's snapshot holds it. */
export const planOf = (quiet: boolean): SessionPlan => ({
  source: "cawco",
  steps: quiet
    ? [
        step(
          "0000000a",
          "Find where the folder rows pad their lead",
          "completed"
        ),
        step("0000000b", "Drop the restyle from GroupParent", "in_progress"),
        step("0000000c", "Run the checks", "pending"),
      ]
    : [
        step("00000001", "Read where the rows are drawn today", "completed"),
        step("00000002", "Put the rail's geometry in railColumns", "completed"),
        step("00000003", "Move Recent and Projects onto it", "completed"),
        step("00000004", "Open the pull request", "completed"),
        step(
          "00000005",
          "Check the phone's sheet at a finger's height",
          "in_progress"
        ),
        step(
          "00000006",
          "Measure every row's lead and end at 390px",
          "in_progress",
          1
        ),
        step(
          "00000007",
          "Settle how the machines list marks its rows",
          "pending"
        ),
      ],
});

/** The pull request its changes go to. */
export const PULLS: SessionPull[] = [
  {
    url: "https://github.com/bewinxed/cockpit/pull/1287",
    ref: "#1287",
    repo: "bewinxed/cockpit",
    title: "Move the sidebar onto the kit's row grid",
    state: "open",
    checks: "pending",
    review: null,
    problem: null,
    movedAt: null,
    head: null,
    ownedAt: now - 40 * MINUTE_MS,
  },
];

/** Its three delegates, two at work and one that reported. */
export const delegatesOf = (parent: string): WorkItemSummary[] =>
  [
    [
      "wi-side-measure",
      "Measure the sidebar's rows on the phone's sheet at 390px",
      "running",
      6,
    ],
    [
      "wi-side-rows",
      "Find every hand-rolled row outside the sidebar",
      "running",
      12,
    ],
    [
      "wi-side-grid",
      "Read the kit's lead grid and report its columns",
      "done",
      24,
    ],
  ].map(([id, title, state, minutes]) => ({
    id: String(id),
    instanceId: `ds-${String(id)}`,
    parentInstanceId: parent,
    title: String(title),
    state: state as WorkItemSummary["state"],
    createdAt: now - Number(minutes) * MINUTE_MS - 10 * MINUTE_MS,
    endedAt: state === "done" ? now - Number(minutes) * MINUTE_MS : null,
    firstLines: { brief: String(title), result: "", error: "" },
    machinePaused: null,
    stalled: null,
    queued: null,
    checkQueue: null,
  }));
