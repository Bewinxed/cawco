/**
 * The comments and replies the hub refused before the update core
 * unsent-words.ts names, as this origin's localStorage kept them: this
 * move's alone, and deleted with it.
 */
import type { Pin, RefusedReplies } from "@cawco/core/comments/model";
import type { MapDoc } from "@cawco/core/doc-maps";
import {
  inkUnder,
  refusedKeys,
  type UnsentDraft,
} from "@cawco/core/unsent-words";

const kept = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};

/** Artifact `id`'s, as drafts; `doc`, a copy of its doc, places a reply. */
export const refusedOf = (
  id: string,
  doc: MapDoc | undefined
): UnsentDraft[] => {
  const known = (pin: string): Pin | undefined => {
    const head = doc?.getMap("pins").get(pin);
    const place = doc?.getMap("places").get(pin);
    return head && place ? ({ ...head, ...place } as Pin) : undefined;
  };
  const keys = refusedKeys(id);
  const pins = kept(keys.pins);
  const replies = kept(keys.replies);
  const whole = Array.isArray(pins) ? (pins as Pin[]) : [];
  const parts = Object.entries(
    replies && typeof replies === "object" ? (replies as RefusedReplies) : {}
  ).flatMap(([pin, { entries }]) => {
    // A pin its copy doesn't hold is the hub's to know; were it gone there too, its words stand on the page as a whole.
    const on = known(pin) ?? {
      id: pin,
      number: 0,
      kind: "comment",
      by: "person",
      at: "",
      anchor: { selector: "body", source: null },
      elements: [],
      thread: [],
    };
    return Array.isArray(entries) ? [{ ...on, thread: entries }] : [];
  });
  return [...whole, ...parts].map((pin) => {
    const ink = doc && inkUnder(doc, pin);
    return { artifact: id, pin, ...(ink ? { ink } : {}) };
  });
};
