/**
 * The updates an agent's transcript draws chips under
 * (ChangedChips.stories.ts), each an `artifact_update` call with the hub's
 * answer naming what it changed by link (core references.ts `changeLink`),
 * on the artifacts the reference fixtures hold (fixtures/references.ts).
 */
import type { Changed } from "@cawco/core/changed-things";
import {
  artifactLink,
  changeLink,
  referenceHref,
} from "@cawco/core/references";
import { MINUTE_MS } from "@cawco/core/time";
import type { Message } from "../types";

const SESSION = "s-changed";

/** An `artifact_update` call on `artifact`, whose answer names `links`. */
const updated = (
  key: string,
  artifact: { id: string; title: string },
  links: string[]
): Message => ({
  id: `changed-${key}`,
  instanceId: SESSION,
  type: "tool.use",
  content: "mcp__cawco__artifact_update",
  timestamp: new Date(Date.now() - 3 * MINUTE_MS).toISOString(),
  toolCallId: `toolu_changed_${key}`,
  metadata: {
    toolName: "mcp__cawco__artifact_update",
    toolInput: { id: artifact.id },
    toolStatus: "success",
    toolResult: `What it changed, as you name each to the person: ${links.join(", ")}.\n${artifactLink(artifact.id, artifact.title)} is at revision 4.`,
  },
});

const PAGE = { id: "art-page", title: "Release health" };
const CANVAS = {
  id: "art-canvas",
  title: "Where the sign-in move touches the hub",
};

const changesOn =
  (artifact: { id: string }) =>
  (
    anchor: string,
    thing: Changed["thing"],
    how: Changed["how"],
    label: string
  ) =>
    changeLink(artifact.id, anchor, { how, thing }, label);
const page = changesOn(PAGE);
const canvas = changesOn(CANVAS);

/** Each update by what a person meets in it. */
export const UPDATES = {
  /** A page whose comments were answered: one of each kind of thing, in each way. */
  page: updated("page", PAGE, [
    page(
      "#headline",
      "heading",
      "updated",
      "Tonight's release is clear to ship"
    ),
    page(
      "#why",
      "paragraph",
      "updated",
      "The migration check passes on a copy of the live database. It took 41 seconds, half of what it did last week."
    ),
    page("#held", "sentence", "new", "Two hubs still stand at 0141."),
    page("#ship", "component", "new", "Button “Hold the release”"),
    page("#latency", "picture", "updated", "Hub latency, last seven days"),
    page(
      "removed:body:Known issues",
      "component",
      "gone",
      "Section “Known issues, none of which block tonight's release”"
    ),
  ]),
  /** A decision page: a card rewritten, one put in, one taken out. */
  cards: updated("cards", PAGE, [
    page(
      "#decision-head",
      "card",
      "updated",
      "Which head fits the phone page?"
    ),
    page("#decision-tiles", "card", "new", "How many tiles stand in a row?"),
    page(
      "removed:#decision-font",
      "card",
      "gone",
      "Which face sets the figures?"
    ),
  ]),
  /** A canvas: a shape moved, words put in, an arrow taken out. */
  canvas: updated("canvas", CANVAS, [
    canvas("hub", "shape", "updated", "Hub, sign-in store"),
    canvas("note", "sentence", "new", "Phones keep their passkey"),
    canvas("removed:old", "shape", "gone", "Arrow"),
  ]),
  /** A page written over whole. */
  whole: updated("whole", PAGE, [
    page("body", "whole", "updated", "Whole page"),
  ]),
  /** Chips written before the hub said what changed: an anchor and a label alone. */
  before: updated("before", PAGE, [
    `[Tonight's release](${referenceHref("change", `${PAGE.id}/#headline`)})`,
    `[Hub, sign-in store](${referenceHref("change", `${CANVAS.id}/hub`)})`,
  ]),
} satisfies Record<string, Message>;
