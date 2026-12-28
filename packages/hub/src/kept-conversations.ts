/**
 * Which of each machine's Claude conversations have to stay, told to the
 * machine as it connects and every {@link KEEP_EVERY_MS} after (agent
 * claude-kept.ts says what takes them, and how one is kept).
 *
 * - **Stays:** a conversation of a session nobody delegated, the person's
 *   own, for as long as its row stands; and a delegate's while its work is
 *   open: its item is live, its workspace stands or is held, it was sent
 *   something it has not read, a step of its plan waits, or a question of
 *   its is open. Each conversation a session went on from stays with it, as
 *   its transcript reads them all.
 * - **Over:** any other delegate's, a summariser's, and a discarded
 *   session's: Claude Code cleans those up by its own period.
 * - **Deleted:** those the person deleted.
 *
 * A conversation two sessions hold stays while either has to. One the hub
 * has no row of is named in none, and its machine leaves it as it is.
 *
 * WHETHER A CONVERSATION IS THERE is the machine's to say, and the mark that
 * it is not (core relaunch.ts `conversation-gone`) says what is true now:
 *
 * - **Marked** by a look that could have found it, as the machine answers
 *   the same ask: every folder it may be in was there and read. A listing
 *   never marks one by leaving it out: until 2026-12-28 it did, and a disk
 *   not mounted, a folder that did not read, or a transcript Claude Code's
 *   listing says nothing of (its first prompt CawCo's own) withdrew the
 *   session's questions and refused it for good.
 * - **Unmarked** by anything that has it ({@link KeptConversations.seen}):
 *   that same look, the catalog a machine registers with or a beat brings,
 *   a transcript written there. Its session is asleep again and starts on
 *   it; what was withdrawn meanwhile stays so, and the session may ask again.
 */
import type { ArtifactNeed } from "@cawco/core/artifact-needs";
import type { ParkedAsk } from "@cawco/core/frames";
import type { InstanceStatus } from "@cawco/core/protocol";
import {
  CONTROL_KEEP_CONVERSATIONS,
  type KeepConversationsRequest,
  knowsNotControl,
} from "@cawco/core/session/controls";
import { HOUR_MS } from "@cawco/core/time";
import { Effect, Schedule } from "effect";
import type { DbShape } from "./db";
import type { SessionConversation } from "./db/kept-conversations";
import type { HubLifetimeShape } from "./lifetime";
import type { MachineCall } from "./machine-answers";
import { nextTurn } from "./next-turn";

/** How often each connected machine is told again. Ours: a file is safe once it was named, and the least period Claude Code takes is a day. */
const KEEP_EVERY_MS = HOUR_MS;

/** The statuses whose session may have a process that reads its files. */
const RUNS: ReadonlySet<InstanceStatus> = new Set([
  "running",
  "starting",
  "stopping",
  "unknown",
]);

/** How many sessions whose conversation is gone are settled before the loop has its next turn. Ours. */
const LOST_AT_ONCE = 8;

export interface KeptConversationsDeps {
  /** Session `instanceId` has its conversation again: what is built of it is read again. */
  readonly back: (instanceId: string) => void;
  /** Runs a machine-scoped daemon function; throws the machine's own words. */
  readonly call: MachineCall;
  readonly db: Pick<
    DbShape,
    | "artifacts"
    | "asks"
    | "conversationsBack"
    | "conversationsGone"
    | "keptConversations"
    | "reachAskers"
  >;
  readonly lifetime: HubLifetimeShape;
  /** Session `instanceId` was marked as having no conversation: what waits on it ends (cut-turns.ts `conversationLost`). */
  readonly lost: (instanceId: string) => void;
  readonly machineName: (machineId: string) => string;
  /** Needs you's artifacts as they stand, those put away with Not now included (artifacts/lane.ts). */
  readonly needs: () => readonly ArtifactNeed[];
  /** The machines connected now. */
  readonly online: () => string[];
  /** Every ask parked now (pending.ts `list`). */
  readonly parked: () => readonly ParkedAsk[];
}

export const createKeptConversations = (deps: KeptConversationsDeps) => {
  const { call, db, lifetime, machineName, needs, online, parked } = deps;

  /** Machine `machineId` has the conversations `sessionIds`: each session marked as having none of them is asleep again. */
  const seen = (machineId: string, sessionIds: readonly string[]): void => {
    for (const instanceId of db.conversationsBack(machineId, sessionIds)) {
      console.log(
        `[kept-conversations] ${instanceId}: ${machineName(machineId)} has its conversation again`
      );
      deps.back(instanceId);
    }
  };

  /** Machine `machineId` looked for the conversations `sessionIds` and has none: each session at rest on one is marked, and what waits on it ends, a few at a time. */
  const gone = async (
    machineId: string,
    sessionIds: readonly string[]
  ): Promise<void> => {
    const marked = db.conversationsGone(machineId, sessionIds);
    for (const [at, instanceId] of marked.entries()) {
      deps.lost(instanceId);
      if (at % LOST_AT_ONCE === LOST_AT_ONCE - 1) {
        await nextTurn();
      }
    }
    if (marked.length > 0) {
      console.log(
        `[kept-conversations] ${machineName(machineId)} has the conversation of ${marked.length} session(s) no more, the first ${marked[0]}`
      );
    }
  };

  /** The sessions with a question open, whoever is to answer it (answer-waits.ts names each source). */
  const asking = (): Set<string> =>
    new Set([
      ...db.asks.open().map((ask) => ask.instanceId),
      ...db.asks.underWay().map((ask) => ask.instanceId),
      ...db.reachAskers(),
      ...parked().flatMap((ask) => ask.instanceId ?? []),
      ...needs().flatMap((need) => {
        const maker = db.artifacts.get(need.artifactId)?.madeBy;
        return maker ? [need.instanceId, maker] : [need.instanceId];
      }),
    ]);

  /** Whether a conversation of `one`'s session has to stay; `open`: the sessions whose work is. */
  const stays = (
    { instanceId, kind, status, workItemId }: SessionConversation,
    open: ReadonlySet<string>
  ): boolean =>
    status !== "discarded" &&
    kind !== "summariser" &&
    (workItemId === null || open.has(instanceId));

  const requestOf = (machineId: string): KeepConversationsRequest => {
    const open = new Set([...db.keptConversations.working(), ...asking()]);
    const keep = new Map<string, KeepConversationsRequest["keep"][number]>();
    const over = new Map<string, KeepConversationsRequest["over"][number]>();
    const rows = db.keptConversations.on(machineId);
    // Where two sessions hold one, it is asked after for the one marked.
    const marked = new Set(
      rows.filter((one) => one.gone).map((one) => one.sessionId)
    );
    for (const one of rows) {
      const { accountId, sessionId, status } = one;
      const stored = {
        accountId,
        sessionId,
        ...(marked.has(sessionId) ? { gone: true as const } : {}),
      };
      if (stays(one, open)) {
        const running = RUNS.has(status) || keep.get(sessionId)?.running;
        keep.set(sessionId, {
          ...stored,
          ...(running ? { running: true as const } : {}),
        });
      } else {
        over.set(sessionId, stored);
      }
    }
    return {
      deleted: db.keptConversations
        .purged(machineId)
        .filter((sessionId) => !(keep.has(sessionId) || over.has(sessionId))),
      keep: [...keep.values()],
      over: [...over.values()].filter(({ sessionId }) => !keep.has(sessionId)),
    };
  };

  /** Machine `machineId` told what `of` takes of its request now. Never fails: one that can't be asked keeps what it has, and is told again. */
  const tell = (
    machineId: string,
    of: (whole: KeepConversationsRequest) => KeepConversationsRequest = (
      whole
    ) => whole
  ): Effect.Effect<void> =>
    Effect.tryPromise({
      try: async () => {
        const answer = await call(machineId, CONTROL_KEEP_CONVERSATIONS, [
          of(requestOf(machineId)),
        ]);
        seen(machineId, answer.found ?? []);
        await gone(machineId, answer.lost ?? []);
        return answer;
      },
      catch: (error) => error,
    }).pipe(
      Effect.match({
        onFailure: (error) => {
          if (!knowsNotControl(error, CONTROL_KEEP_CONVERSATIONS)) {
            console.warn(
              `[kept-conversations] ${machineName(machineId)} could not be told which conversations stay: ${error instanceof Error ? error.message : String(error)}`
            );
          }
        },
        onSuccess: ({ failed, kept, released }) => {
          if (released > 0) {
            console.log(
              `[kept-conversations] ${machineName(machineId)}: ${kept} kept, ${released} let go`
            );
          }
          const [first] = failed;
          if (first) {
            console.warn(
              `[kept-conversations] ${machineName(machineId)}: ${failed.length} not kept or let go yet, the first ${first.sessionId}: ${first.error}`
            );
          }
        },
      })
    );

  lifetime.fork(
    "conversations kept",
    Effect.suspend(() =>
      Effect.forEach(online(), (machineId) => tell(machineId), {
        concurrency: "unbounded",
        discard: true,
      })
    ).pipe(
      Effect.repeat(Schedule.spaced(KEEP_EVERY_MS)),
      Effect.delay(KEEP_EVERY_MS)
    )
  );

  return {
    /** Machine `machineId` connected: told all of it. */
    connected: (machineId: string): void => {
      lifetime.fork("conversations kept", tell(machineId));
    },
    /** The person deleted a session on `machineId`: what is kept of it goes at once, the conversations it went on from too. */
    deleted: (machineId: string): void => {
      lifetime.fork(
        "deleted conversations let go",
        tell(machineId, ({ deleted }) => ({ deleted, keep: [], over: [] }))
      );
    },
    seen,
  };
};

export type KeptConversations = ReturnType<typeof createKeptConversations>;
