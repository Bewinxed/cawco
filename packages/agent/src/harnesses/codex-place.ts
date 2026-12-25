/**
 * Where a workspace session's Codex runs its commands, kept true while the
 * boundary they run in changes.
 *
 * Codex runs a workspace's commands in an execution environment: `codex
 * exec-server` over stdio, inside the boundary (codex-home.ts
 * `workspaceEnvironments`). It never starts one a second time (codex-rs
 * exec-server/src/client.rs `can_reconnect`, 0.180.0): once the exec-server
 * has ended, with its boundary (replaced as its access narrowed, started
 * again after a crash) or by itself (an OOM kill), every later command of the
 * session fails with "exec-server transport disconnected", in later turns
 * too. So a session has spare environments, which start nothing until they
 * are used, and moves on to the next one as Codex says the one in use is gone
 * (`thread/environment/disconnected`): its open turn by
 * `turn/settings/update`, each subagent's by `thread/environment/attach`, and
 * every later turn by naming it. The spare's executor waits for the boundary
 * that comes (boundary/exec.ts `execScript`), and the session is told what
 * was stopped once it is up.
 *
 * With none left, or one that didn't come up, there is nothing to run a
 * command in ({@link PlaceSession.lost}).
 *
 * Which one is in use is Codex's to say (`environment/status`), so an agent
 * that takes the session back needs no record of it, and a session started
 * by a build before the spares is known by Codex not knowing them.
 */
import { lookUntil } from "@cawco/core/effect/poll";
import { makeLock } from "@cawco/core/keyed-lock";
import { codexWords } from "@cawco/core/words/codex";
import { Effect, type Fiber } from "effect";
import { takeNotice } from "../boundary/state";
import { letGo, runPromise } from "../daemon-runtime";
import { fromPromise, type Rejected } from "../rejected";
import { environmentIds } from "./codex-home";
import type * as V2 from "./codex-protocol/v2.gen";
import type { CodexPeer } from "./codex-rpc";

/** What a session's place needs of the session. */
interface PlaceSession {
  readonly cwd: string;
  readonly instanceId: string;
  /** Nothing is left to run the session's commands in. */
  readonly lost: () => void;
  readonly peer: CodexPeer;
  /** The commands the session runs now, in a turn and past one. */
  readonly running: () => string[];
  /** Has the session's model read `words`: in the turn that runs, else in its next. */
  readonly tell: (words: string) => Promise<void>;
  /** Its thread, once open. */
  readonly thread: () => string | undefined;
  /** The turn it runs, by Codex's id. */
  readonly turn: () => string | undefined;
  readonly workspace: string;
}

/** Where a session's commands run ({@link codexPlace}). */
export type CodexPlace = ReturnType<typeof codexPlace>;

export const codexPlace = (session: PlaceSession) => {
  const { cwd, instanceId, peer, workspace } = session;
  const ids = environmentIds(workspace);
  /** The environment in use, by its place among {@link ids}. */
  let at = 0;
  /** Whether the one in use was seen running. */
  let up = false;
  let lost = false;
  let closed = false;
  /** The commands the last environment's end cut, until the session is told. */
  let cut: string[] = [];
  /** One change of environment at a time, a turn's start behind it. */
  const moves = makeLock();
  /** The look at the environment in use as it comes up. */
  let coming: Fiber.Fiber<unknown> | undefined;

  const inUse = (): string => ids[at] ?? "";
  const environment = (): V2.TurnEnvironmentParams => ({
    environmentId: inUse(),
    cwd,
  });

  const statusOf = (id: string) =>
    fromPromise(() =>
      peer.request("environment/status", { environmentId: id })
    ).pipe(Effect.map(({ status }) => status));

  const lose = Effect.sync(() => {
    lost = true;
    session.lost();
  });

  /** The session told what the boundary's end stopped: CawCo's own line to the workspace's sessions, or, where it left none, the commands cut. */
  const tellStopped = Effect.gen(function* () {
    const line = yield* fromPromise(() => takeNotice(workspace));
    const words =
      line ?? (cut.length > 0 ? codexWords.boundaryBack(cut) : undefined);
    cut = [];
    if (words) {
      yield* fromPromise(() => session.tell(words));
    }
  });

  /** Looks at the environment in use until it runs, and says then what was stopped; or until it failed to start, its executor having waited for a boundary that didn't come. */
  const comeUp = Effect.fnUntraced(function* () {
    const id = inUse();
    const looked = yield* lookUntil(
      { until: (status: V2.EnvironmentStatusKind) => status !== "pending" },
      statusOf(id)
    );
    // Moved on from meanwhile, the next one has a look of its own.
    if (id !== inUse()) {
      return;
    }
    if (looked.kind === "found" && looked.value === "ready") {
      up = true;
      yield* tellStopped;
    } else {
      yield* lose;
    }
  });

  /** `work` begun, its failure said; nothing once the session's app-server is gone. */
  const begin = (
    work: Effect.Effect<unknown, Rejected>
  ): Fiber.Fiber<unknown> =>
    letGo(
      `codex ${instanceId}: where its commands run`,
      Effect.suspend(() => (closed ? Effect.void : work))
    );

  const watch = (): void => {
    coming?.interruptUnsafe();
    coming = begin(comeUp());
  };

  /** The session's turn runs its next command in the environment in use. One that ended meanwhile is no failure: the next names it. */
  const moveTurn = (thread: string, turn: string) =>
    fromPromise(() =>
      peer.request("turn/settings/update", {
        threadId: thread,
        turnId: turn,
        environments: [environment()],
      })
    );

  /**
   * A subagent's turn, and its later ones, given the environment in use
   * beside the one that is gone: Codex takes no other change of a subagent
   * from its client, and tells the subagent's model which is offline. One
   * whose turn ended meanwhile is given it as its next begins.
   */
  const attach = (thread: string, turn: string) =>
    fromPromise(() =>
      peer.request("thread/environment/attach", {
        threadId: thread,
        turnId: turn,
        ...environment(),
      })
    ).pipe(
      Effect.asVoid,
      Effect.catch((error) =>
        Effect.logWarning(
          `[codex] ${instanceId}: its subagent ${thread} was not given ${inUse()}: ${error.message}`
        )
      )
    );

  /** Each subagent's turn that runs now. */
  const subagentTurns = Effect.fnUntraced(function* (own: string) {
    const loaded = yield* fromPromise(() =>
      peer.request("thread/loaded/list", {})
    );
    const found: { thread: string; turn: string }[] = [];
    for (const thread of loaded.data) {
      if (thread === own) {
        continue;
      }
      const turns = yield* fromPromise(() =>
        peer.request("thread/turns/list", {
          threadId: thread,
          limit: 1,
          sortDirection: "desc",
          itemsView: "notLoaded",
        })
      );
      const [last] = turns.data;
      if (last?.status === "inProgress") {
        found.push({ thread, turn: last.id });
      }
    }
    return found;
  });

  /** The first environment from the one at `from` on that runs, or was never used, put in use; whether there is one. */
  const next = Effect.fnUntraced(function* (from: number) {
    for (const [place, id] of ids.entries()) {
      if (place < from) {
        continue;
      }
      const status = yield* statusOf(id);
      if (status === "ready" || status === "pending") {
        at = place;
        up = status === "ready";
        return true;
      }
      // A session of a build before the spares knows none of them.
      if (status === "unknown") {
        return false;
      }
    }
    return false;
  });

  /** On to the next environment ({@link next}), and every turn that runs with it. */
  const move = Effect.fnUntraced(function* (from: number) {
    if (!(yield* next(from))) {
      yield* lose;
      return;
    }
    if (up) {
      // The agent before this one moved the session here, and said so.
      cut = [];
    }
    const own = session.thread();
    if (at === 0 || own === undefined) {
      return;
    }
    yield* Effect.logInfo(
      `[codex] ${instanceId}: its commands run in ${inUse()} from now`
    );
    const turn = session.turn();
    if (turn !== undefined) {
      yield* moveTurn(own, turn);
    }
    const subagents = yield* subagentTurns(own);
    for (const one of subagents) {
      yield* attach(one.thread, one.turn);
    }
    if (!up && (turn !== undefined || subagents.length > 0)) {
      watch();
    }
  });

  return {
    /** What a turn names to run in the environment in use. */
    environments: (): V2.TurnEnvironmentParams[] => [environment()],

    /** Whether there is somewhere to run a turn's commands, once every move under way is made. */
    ready: (): Promise<boolean> => moves.run(() => Promise.resolve(!lost)),

    /** Where a session taken back runs its commands, as Codex says it: its open turn is moved there. */
    takenBack: (): Promise<void> => runPromise(moves.withLock(move(0))),

    /** Codex lost its environment `id`. */
    disconnected(id: string): void {
      if (id === inUse() && !lost) {
        cut = session.running();
        begin(moves.withLock(move(at + 1)));
      }
    },

    /** Codex lost an environment with no agent there, as one that takes the session back reads it: {@link takenBack} moves on. */
    wasDisconnected(): void {
      cut = session.running();
    },

    /** A turn began, the session's own or a subagent's: one that names an environment that is gone is moved to the one in use. */
    turnStarted(thread: string, turn: string): void {
      const own = thread === session.thread();
      if (at > 0) {
        begin(
          moves.withLock(own ? moveTurn(thread, turn) : attach(thread, turn))
        );
      }
      if (!own) {
        return;
      }
      if (up) {
        begin(tellStopped);
      } else {
        watch();
      }
    },

    /** The session's app-server is gone. */
    close(): void {
      closed = true;
      coming?.interruptUnsafe();
    },
  };
};
