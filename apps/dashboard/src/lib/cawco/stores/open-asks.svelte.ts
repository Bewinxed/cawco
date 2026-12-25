/**
 * What a conversation has open with the person, gathered once for every
 * surface that draws it (its composer, its list of what waits, its
 * overview), so none of them says something waits that another does not:
 * the asks it and its delegates at any depth parked, and the picks and
 * decision cards they put to them, each with where the conversation's own
 * page stands it.
 */
import type { ParkedItem } from "@cawco/core/parked";
import { parkedId } from "@cawco/core/parked";
import { connectSignIns } from "../transcript/connect-sign-ins.svelte";
import { asksStore } from "./asks.svelte";
import { needsStore } from "./needs.svelte";
import { parkedStore } from "./parked.svelte";
import type { BlockedRequest } from "./sessions.svelte";

/** A parked ask, or a pick or a decision card. */
export type OpenAsk =
  | {
      id: string;
      kind: "request";
      request: BlockedRequest;
      /** The composer grows into it, or, a sign-in, its card stands in the transcript. */
      stands: "composer" | "transcript";
    }
  | {
      /** The session whose list holds it. */
      holder: string;
      id: string;
      item: ParkedItem;
      kind: "pick";
      /** The composer grows into it, or, an enlarged one of the conversation's own, it is made on its page in the panel. */
      stands: "composer" | "panel";
    };

/** The parked asks of `conversation`: its own, those it made that are parked elsewhere, then its delegates', a sign-in until the hub has signed in for it. */
const requestsOf = (conversation: string): OpenAsk[] => {
  const own = asksStore.blocked.filter(
    (row) => row.instanceId === conversation
  );
  const elsewhere = asksStore.blocked.filter(
    ({ instanceId, request }) =>
      instanceId !== conversation && request.originInstanceId === conversation
  );
  return [...own, ...elsewhere, ...asksStore.asksUnder(conversation)].flatMap(
    (request): OpenAsk[] => {
      const { connectAsk, requestId: id } = request.request;
      return connectAsk && connectSignIns.of(id).stage === "done"
        ? []
        : [
            {
              id,
              kind: "request",
              request,
              stands: connectAsk ? "transcript" : "composer",
            },
          ];
    }
  );
};

/** The delegates of `conversation`, at any depth, with a pick that waits on the person. */
const picksUnder = (conversation: string): string[] => [
  ...new Set(
    needsStore.artifactNeedsOpen
      .map((need) => need.instanceId)
      .filter(
        (id) =>
          id !== conversation && asksStore.conversationOf(id) === conversation
      )
  ),
];

/** The open picks of `conversation`: its own (`served`, its list as the page's server load read it, until this page's own lands), then its delegates'. */
const picksOf = (
  conversation: string,
  served: ParkedItem[] | undefined
): OpenAsk[] => {
  const inNeeds = new Set(
    needsStore.artifactNeedsOpen.map((need) => need.artifactId)
  );
  const openOf = (holder: string): Extract<OpenAsk, { kind: "pick" }>[] =>
    (
      parkedStore.itemsOf(holder) ??
      (holder === conversation ? served : undefined) ??
      []
    )
      .filter(parkedStore.isOpen)
      .map((item) => ({
        holder,
        id: parkedId(item),
        item,
        kind: "pick",
        stands:
          holder === conversation && item.pick === "enlarged"
            ? "panel"
            : "composer",
      }));
  return [
    // An enlarged one put away with Not now waits in Library, as Needs you has it.
    ...openOf(conversation).filter(
      ({ item, stands }) =>
        stands === "composer" || inNeeds.has(item.artifact.id)
    ),
    ...picksUnder(conversation).flatMap(openOf),
  ];
};

/** What each conversation has open with the person. */
export const openAsksStore = {
  /** Everything `conversation` has open, each once: asks that hold an agent's turn, then picks. */
  of(conversation: string, served?: ParkedItem[]): OpenAsk[] {
    const byId = new Map<string, OpenAsk>();
    for (const one of [
      ...requestsOf(conversation),
      ...picksOf(conversation, served),
    ]) {
      if (!byId.has(one.id)) {
        byId.set(one.id, one);
      }
    }
    return [...byId.values()];
  },
  /** The delegates whose lists hold some of them: read with the conversation's own (stores/parked.svelte.ts `readParked`). */
  picksUnder,
};
