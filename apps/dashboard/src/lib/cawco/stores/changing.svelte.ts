/**
 * The questions off the person's list while what they ask about is being
 * changed (core changing.ts), as the hub lists them beside Needs you
 * (stores/needs `changing`): what a design's panel, a conversation's list
 * and a card say of them. Each stands in its conversation's run all the
 * same (stores/open-asks.svelte.ts), drawn as any: a pick from its
 * session's list, an ask from what is held here ({@link changingStore.asks}).
 *
 * An answer given meanwhile is taken as any (hub changing.ts). It counts
 * for nothing: no count and no mark that needs the person has it.
 */
import {
  artifactQuestionOf,
  type ChangingQuestion,
} from "@cawco/core/changing";
import { parkedId } from "@cawco/core/parked";
import { SvelteMap } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import { failureClause, hubData } from "#lib/platform/hub-read.js";
import type { FrameOf } from "../hub/frames";
import { minimizedCards } from "../minimized-cards.svelte";
import { refusals } from "../refusals.svelte";
import { needsStore } from "./needs.svelte";
import { type BlockedRequest, pendingOf } from "./sessions.svelte";

/** Each ask off the list, by its id, as its card is drawn: as this page last held it, then as the hub does. */
const asks = new SvelteMap<string, BlockedRequest>();
/** The asks read from the hub since they left the list, or on their way. */
const reads = new Map<string, Promise<void>>();

/** Ask `row` left the list: it stays drawn as it was, wherever it is up, until the hub's own is read. */
export function askLeft(row: BlockedRequest): void {
  const id = row.request.requestId;
  asks.set(id, row);
  reads.delete(id);
}

/** Ask `id` is over, or back on the list, which draws it. */
export function askOff(id: string): void {
  asks.delete(id);
  reads.delete(id);
}

/** The id question `one` has on a composer: an ask's own, a pick's by its artifact and key. */
export const composerIdOf = ({ question }: ChangingQuestion): string => {
  const own = artifactQuestionOf(question);
  return own
    ? parkedId({
        artifact: { id: own.id, name: "", title: "" },
        key: own.key,
      })
    : question;
};

async function readFromHub({
  askedBy,
  question,
}: ChangingQuestion): Promise<void> {
  const { machineId, payload } = await hubData(
    hub.api.asks({ id: question }).get()
  );
  if (needsStore.changing.some((one) => one.question === question)) {
    asks.set(question, {
      cwd: "",
      hostname: machineId,
      instanceId: askedBy.id,
      machineId,
      request: pendingOf(payload, 0),
      stale: false,
    });
  }
}

/** Ask `one`, read from the hub as it holds it while its subject is changed, once: a pick is read with its session's list. */
export function readChanging(one: ChangingQuestion): Promise<void> {
  if (one.of) {
    return Promise.resolve();
  }
  let read = reads.get(one.question);
  if (!read) {
    read = readFromHub(one).catch((error: unknown) => {
      // The next look asks again.
      reads.delete(one.question);
      throw error;
    });
    reads.set(one.question, read);
  }
  return read;
}

/** The question he pressed, until its conversation's composer has it up. */
let wanted = $state.raw<ChangingQuestion | null>(null);

/** Where the refusal to bring ask `id` up is said (refusals.svelte.ts). */
export const raiseKey = (id: string): string => `raise:${id}`;

/** Brings `one` up on its conversation's composer; why it did not come stands at {@link raiseKey}. */
export async function raiseChanging(one: ChangingQuestion): Promise<void> {
  const key = raiseKey(one.question);
  try {
    await readChanging(one);
    wanted = one;
    refusals.delete(key);
  } catch (error) {
    refusals.set(key, {
      reason: `The question was not opened: ${failureClause(error)}.`,
    });
  }
}

/** Needs you's frame as it comes, before the store takes it: an ask no longer in it is drawn from here no more, and a question no longer in it, folded to its bar before, is folded no more: it is back to be read. Unfolded as it left, one with his words in it stood up by itself. */
export function hearChanging(frame: FrameOf<"artifact.needs">): void {
  const now = frame.changing ?? [];
  const off = new Set(now.map((one) => one.question));
  for (const id of [...asks.keys()]) {
    if (!off.has(id)) {
      askOff(id);
    }
  }
  minimizedCards.raise(
    ...needsStore.changing
      .filter((one) => !off.has(one.question))
      .map(composerIdOf)
  );
}

export const changingStore = {
  /** Every question off the list now, the first to leave first. */
  get all(): readonly ChangingQuestion[] {
    return needsStore.changing;
  },
  /** The asks among them, each as its card is drawn. */
  get asks(): BlockedRequest[] {
    return [...asks.values()];
  },
  /** Whether the question on a composer as `id` is one of them. */
  has: (id: string): boolean =>
    asks.has(id) || changingStore.of(id) !== undefined,
  /** What is being worked on of the question on a composer as `id`; undefined for one that waits on him. */
  of: (id: string): ChangingQuestion | undefined =>
    needsStore.changing.find((one) => composerIdOf(one) === id),
  /** The questions about artifact `id` among them. */
  on: (id: string): ChangingQuestion[] =>
    needsStore.changing.filter((one) => one.artifact?.id === id),
  /** A composer has the question pressed up. */
  took: (): void => {
    wanted = null;
  },
  /** The question pressed to come up; null once a composer took it ({@link took}). */
  get wanted(): ChangingQuestion | null {
    return wanted;
  },
};
