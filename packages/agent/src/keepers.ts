/**
 * The machine's session keepers as this agent reaches them (core keepers.ts):
 * the current one, which every new session start and relaunch goes to, and
 * any retiring one, still holding the sessions it started before a handover.
 * A session keeps the connection to the keeper that holds it for as long as
 * it runs there; what a restarted agent takes back, it takes back from
 * whichever keeper holds it.
 */
import { Gone } from "@cawco/core/bounded";
import { holderOf, type KeeperWord } from "@cawco/core/handover";
import {
  currentEndpoint,
  type FoundKeeper,
  type KeeperName,
  keeperEndpoints,
  machineEndpoint,
} from "@cawco/core/keepers";
import type { SessiondProcInfo } from "@cawco/core/sessiond";
import { unhandled } from "@cawco/core/unhandled";
import { Cache, Duration, Effect, Exit, Option, Schedule } from "effect";
import { runFork, runPromise, runSync } from "./daemon-runtime";
import { fromPromise } from "./rejected";
import { keeperJobsHere } from "./service-manager/keeper-job";
import {
  adhocKeeperPid,
  END_GRACE_MS,
  ensureSessiond,
  SessiondClient,
  serviceManaged,
} from "./sessiond-client";

/** How often a process told to end is looked for ({@link KeeperPool.ended}). */
const END_LOOK_MS = 50;

/** A dial that found no keeper there: a file left by one that is gone, or none at all. */
const NOBODY_THERE = new Set(["ECONNREFUSED", "ENOENT"]);
const nobodyThere = (error: unknown): boolean =>
  error instanceof Error &&
  "code" in error &&
  typeof error.code === "string" &&
  NOBODY_THERE.has(error.code);

/** A reading that ended with no keeper there: none listened, or the one that did ended before it answered ({@link Gone}). */
const keeperGone = (error: unknown): boolean =>
  nobodyThere(error) || error instanceof Gone;

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * What a reading throws when keepers that are there could not be read, for
 * a reason other than their end: whether one of them holds a child is not
 * known, so "no keeper holds it" is never said past them, nor is a listing
 * without them whole.
 */
const notKnown = (what: string, unanswered: readonly string[]): Error =>
  new Error(
    `[sessiond] ${what} is not known: ${unanswered.length === 1 ? "a keeper" : `${unanswered.length} keepers`} could not be read: ${unanswered.join("; ")}`
  );

/**
 * One look at every keeper there, `look`, that no handover moved under. A
 * handover renames the keepers' sockets (core keepers.ts `publishKeeper`): a
 * look across that moment dials a name that has gone on to the next keeper,
 * and reads the one that had it as not there, with every session it holds.
 * So the keepers are listed again after it, and a look they moved under is
 * let go (`drop`) and taken again.
 */
const lookAtKeepers = async <T>(
  look: (found: FoundKeeper[]) => Promise<T>,
  drop: (seen: T) => void = () => undefined
): Promise<T> => {
  const found = await keeperEndpoints();
  const seen = await look(found);
  if (Bun.deepEquals(found, await keeperEndpoints())) {
    return seen;
  }
  drop(seen);
  return await lookAtKeepers(look, drop);
};

/** One held child, with the keeper that holds it and the epoch its seqs count in. */
export interface HeldProc extends SessiondProcInfo {
  client: SessiondClient;
  /** Its keeper's boot epoch: with its pid, the space its ring's seqs count in. */
  epoch: string;
}

/**
 * One keeper's word for one reading (core handover.ts {@link KeeperWord},
 * with each child it lists): its listing, its end, or why it could not be read.
 */
export type KeeperReading =
  | { kind: "listed"; procs: HeldProc[] }
  | { kind: "ended" }
  | { kind: "unanswered"; why: string };

/** A reading as the handover reads it: the live children's ids, the end, or why not. */
const keeperWord = (reading: KeeperReading): KeeperWord =>
  reading.kind === "listed"
    ? {
        kind: "listed",
        alive: reading.procs
          .filter((proc) => proc.alive)
          .map((proc) => proc.procId),
      }
    : reading;

/**
 * One connection per keeper, by the keeper's own endpoint, dialled lazily and
 * again once it has ended or its keeper is draining. Each harness keeps one,
 * as each kept its one connection before keepers ran side by side.
 *
 * A READING OF THE KEEPERS WAITS ON EACH KEEPER'S OWN WORD: its listing, or
 * its connection's end, which is the keeper's end ({@link Gone}); a
 * wedged one reaches that end once the watchdog ends it (keeper-watchdog.ts).
 * Never on a timer. A keeper answers a `list` in the turn of its loop that
 * reads it, but writes the answer on the same ordered socket as every ring
 * it is replaying to this agent, behind them: after an update, the keeper of
 * the build before held every session, and while each one's ring was read
 * for its attach, its listing took more than the two seconds the reading
 * gave it. Its sessions were read as held by nobody, started afresh, and
 * the starts failed with the item each one ran (build-box, 2026-10-16 18:43).
 */
export class KeeperPool {
  /**
   * The connection held per keeper endpoint: one dial, shared by every
   * caller asking meanwhile; kept once it answers, until its keeper retires
   * it; a dial that failed is not kept, and the next caller dials again.
   */
  readonly #clients = runSync(
    Cache.makeWith(
      (endpoint: string) =>
        // Waits on the keeper's welcome or its end, as every reading here does.
        SessiondClient.dial(endpoint),
      {
        capacity: Number.POSITIVE_INFINITY,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.infinity : 0),
      }
    )
  );

  /**
   * The connection new work goes to: the current keeper's, the one the
   * machine's endpoint names now. Once the endpoint names another keeper,
   * this is that one's: the keeper before keeps what it holds, reached
   * through {@link all} and {@link holding}.
   */
  async current(): Promise<SessiondClient> {
    const machine = machineEndpoint();
    const endpoint = await currentEndpoint(machine);
    const known = await runPromise(
      Cache.getOption(this.#clients, endpoint).pipe(
        Effect.map(Option.getOrUndefined),
        Effect.orElseSucceed(() => undefined)
      )
    );
    if (known && !known.retired) {
      return known;
    }
    await ensureSessiond(machine);
    return this.#client(await currentEndpoint(machine));
  }

  /**
   * The connection to keeper `keeper` at its own endpoint while it answers
   * there, current or not: an update's helper starts a build's keeper there
   * before the machine's endpoint names it. None before it starts, or once
   * it is gone.
   */
  async of(keeper: KeeperName): Promise<SessiondClient | undefined> {
    const found = (await keeperEndpoints()).find(
      (one) =>
        one.keeper.kind === keeper.kind && one.keeper.version === keeper.version
    );
    return found
      ? await this.#client(found.endpoint).catch(() => undefined)
      : undefined;
  }

  /** Connections to every keeper there, the current one first; one that is gone is left out, and one that could not be reached is unknown ({@link notKnown}). */
  async all(): Promise<SessiondClient[]> {
    const clients = await lookAtKeepers((found) =>
      Promise.all(
        found.map(({ endpoint }) =>
          this.#client(endpoint).catch((error: unknown) => {
            if (keeperGone(error)) {
              this.#sayGone(endpoint, error);
              return;
            }
            return `${endpoint}: ${reasonOf(error)}`;
          })
        )
      )
    );
    const unanswered = clients.filter(
      (one): one is string => typeof one === "string"
    );
    if (unanswered.length > 0) {
      throw notKnown("the keepers there", unanswered);
    }
    return clients.filter(
      (client): client is SessiondClient => client instanceof SessiondClient
    );
  }

  /**
   * Every child each keeper there lists, live or not, with its keeper; the
   * current keeper's first. A keeper that could not be read makes the
   * listing unknown: {@link notKnown}, never a listing without it.
   */
  async held(): Promise<HeldProc[]> {
    const readings = await this.#survey();
    const unanswered = readings.flatMap(({ reading }) =>
      reading.kind === "unanswered" ? [reading.why] : []
    );
    if (unanswered.length > 0) {
      throw notKnown("what the keepers hold", unanswered);
    }
    return readings.flatMap(({ reading }) =>
      reading.kind === "listed" ? reading.procs : []
    );
  }

  /**
   * The keeper holding a live child under `procId`, as the handover decides
   * it (core handover.ts {@link holderOf}): the current one's answer first;
   * undefined only once every keeper there has listed or ended and none
   * holds it. A keeper that could not be read makes it unknown: {@link
   * notKnown}, naming each.
   */
  async holding(procId: string): Promise<HeldProc | undefined> {
    const readings = await this.#survey();
    const holder = holderOf(
      procId,
      readings.map(({ endpoint }) => endpoint),
      Object.fromEntries(
        readings.map(({ endpoint, reading }) => [endpoint, keeperWord(reading)])
      )
    );
    if (holder.kind === "absent") {
      return;
    }
    if (holder.kind === "unknown") {
      throw notKnown(
        `which keeper holds ${procId}`,
        readings.flatMap(({ reading }) =>
          reading.kind === "unanswered" ? [reading.why] : []
        )
      );
    }
    const listed = readings.find(({ endpoint }) => endpoint === holder.keeper);
    return listed?.reading.kind === "listed"
      ? listed.reading.procs.find(
          (proc) => proc.procId === procId && proc.alive
        )
      : undefined;
  }

  /** The keepers there, the current one first. */
  async endpoints(): Promise<string[]> {
    return (await keeperEndpoints()).map(({ endpoint }) => endpoint);
  }

  /**
   * One keeper's word, waited on for as long as it takes: its listing, or
   * its end. A keeper that ended before it answered, or an endpoint nothing
   * listens on (`ECONNREFUSED`, `ENOENT`: a file a keeper that is gone left,
   * {@link keeperEndpoints}), holds nothing; its end is said once, with why.
   * One that is there and could not be read for another reason is
   * unanswered, with why. Never rejects.
   */
  async read(endpoint: string): Promise<KeeperReading> {
    try {
      const client = await this.#client(endpoint);
      const welcome = await client.list();
      return {
        kind: "listed",
        procs: welcome.procs.map((proc) => ({
          ...proc,
          client,
          epoch: welcome.epoch,
        })),
      };
    } catch (error) {
      if (keeperGone(error)) {
        this.#sayGone(endpoint, error);
        return { kind: "ended" };
      }
      console.warn(
        `[sessiond] ${endpoint} could not be read: ${reasonOf(error)}`
      );
      return { kind: "unanswered", why: `${endpoint}: ${reasonOf(error)}` };
    }
  }

  /** One reading of every keeper there, the current one first, each {@link read}. */
  async #survey(): Promise<{ endpoint: string; reading: KeeperReading }[]> {
    return await lookAtKeepers((found) =>
      Promise.all(
        found.map(async ({ endpoint }) => ({
          endpoint,
          reading: await this.read(endpoint),
        }))
      )
    );
  }

  /** The endpoints already said to be a keeper that is gone, each said once. */
  readonly #saidGone = new Set<string>();

  /** Says once that the keeper at `endpoint` is gone, and so is what it held. */
  #sayGone(endpoint: string, error: unknown): void {
    if (this.#saidGone.has(endpoint)) {
      return;
    }
    this.#saidGone.add(endpoint);
    console.info(
      error instanceof Gone
        ? `[sessiond] the keeper at ${endpoint} ended before it answered, and what it held ended with it`
        : `[sessiond] ${endpoint} answers nothing (${error instanceof Error && "code" in error ? String(error.code) : undefined}): read as a file a keeper that is gone left`
    );
  }

  /** The keeper whose boot epoch is `epoch` (each connection learns its keeper's from its welcome), while it answers. */
  async byEpoch(epoch: string): Promise<SessiondClient | undefined> {
    return (await this.all()).find((client) => client.epoch === epoch);
  }

  /**
   * A start under `procId` on the current keeper (`current`) replaces the
   * child another keeper holds under it, as a keeper replaces its own: that
   * one is killed with everything it started. A relaunch ends its process
   * first; this is for one that has not gone yet.
   */
  async replaceElsewhere(
    procId: string,
    current: SessiondClient
  ): Promise<void> {
    for (const client of await this.all()) {
      if (client.epoch === current.epoch) {
        continue;
      }
      const held = (await client.list()).procs.some(
        (proc) => proc.procId === procId && proc.alive
      );
      if (held) {
        console.info(
          `[sessiond] ${procId} starts on the current keeper; the process a retiring keeper still held under it is killed`
        );
        await client.signal(procId, "SIGKILL");
      }
    }
  }

  /** The keepers holding a live process under `procId` now. */
  async #holding(procId: string): Promise<SessiondClient[]> {
    const read = (await this.all()).map(async (client) =>
      (await client.list()).procs.some(
        (proc) => proc.procId === procId && proc.alive
      )
        ? [client]
        : []
    );
    return (await Promise.all(read)).flat();
  }

  /**
   * Returns once no process runs under `procId` on any keeper: for a caller
   * that writes what that process wrote, which has been told to end and
   * writes as it goes. One still there after {@link END_GRACE_MS} is killed.
   */
  async ended(procId: string): Promise<void> {
    const gone = fromPromise(() => this.#holding(procId)).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(END_LOOK_MS),
        until: (holding) => holding.length === 0,
      }),
      Effect.timeoutOption(END_GRACE_MS)
    );
    if (Option.isSome(await runPromise(gone))) {
      return;
    }
    console.warn(
      `[sessiond] ${procId}: still running ${END_GRACE_MS} ms after it was told to end; it is killed`
    );
    for (const client of await this.#holding(procId)) {
      await client.signal(procId, "SIGKILL");
    }
    if (Option.isNone(await runPromise(gone))) {
      throw new Error(
        `The process this start replaces (${procId}) didn't end.`
      );
    }
  }

  /** Closes every connection; the keepers, and what they hold, are untouched. */
  close(): void {
    // Each connection held or still dialled is read before it is let go,
    // and closed once it answers.
    for (const endpoint of [...runSync(Cache.keys(this.#clients))]) {
      runFork(
        Cache.getOption(this.#clients, endpoint).pipe(
          Effect.map(Option.map((client) => client.close())),
          Effect.ignore
        )
      );
    }
    runSync(Cache.invalidateAll(this.#clients));
  }

  /**
   * The keeper's connection: the one held, while it may carry work;
   * otherwise one dial, shared by every caller asking meanwhile. The promise
   * edge of the connections' cache.
   */
  #client(endpoint: string): Promise<SessiondClient> {
    const clients = this.#clients;
    return runPromise(
      Cache.get(clients, endpoint).pipe(
        Effect.flatMap((client) =>
          client.retired
            ? // Retired: let go, unless another caller has already, and
              // dialled again (or joined the dial in flight).
              Cache.invalidateWhen(
                clients,
                endpoint,
                (held) => held === client
              ).pipe(Effect.andThen(Cache.get(clients, endpoint)))
            : Effect.succeed(client)
        )
      )
    );
  }
}

/**
 * The keepers that run on this machine, by the word of whoever starts them:
 * its service manager, or this agent's own record of the one it started.
 */
const keeperPids = async (): Promise<number[]> => {
  if (!serviceManaged()) {
    return [(await adhocKeeperPid()) ?? []].flat();
  }
  const pids = await Promise.all(
    (await keeperJobsHere()).map((job) => job.pid())
  );
  return pids.flatMap((pid) => pid ?? []);
};

/** One keeper as {@link withKeepers} hands it: a connection of its own, closed after. */
export interface KeeperConnection {
  client: SessiondClient;
  /** Whether the machine's endpoint names it. */
  current: boolean;
  endpoint: string;
  keeper: KeeperName;
}

/** One keeper there that could not be read, and why: what it holds is not known. */
export interface UnansweredKeeper {
  /** Whether the machine's endpoint names it. */
  current: boolean;
  endpoint: string;
  keeper: KeeperName;
  why: string;
}

/**
 * A fresh connection to every keeper there, the current one first, for one
 * reading, each keeper's word its own; each connection is closed once `use`
 * has finished. An endpoint nothing answers on is a keeper that is gone, and
 * is left out. One that is there and gives no welcome for the fleet's quiet
 * spell (sessiond-client.ts `dialKeeper`), ends before it, or refuses the dial for another
 * reason is `unanswered`, with why: never a keeper read as holding nothing.
 * For what decides each keeper by its own reading (the updater's tending of
 * the retiring keepers); a reading that needs the whole machine is
 * {@link withKeepers}.
 */
export async function withEachKeeper<T>(
  use: (
    answered: KeeperConnection[],
    unanswered: UnansweredKeeper[]
  ) => Promise<T>
): Promise<T> {
  const settled = await lookAtKeepers(
    (found) =>
      Promise.all(
        found.map(async (one) => {
          try {
            return {
              ...one,
              read: await SessiondClient.connect(one.endpoint),
            };
          } catch (error) {
            return { ...one, refused: error };
          }
        })
      ),
    (seen) => {
      for (const one of seen) {
        if ("read" in one && one.read.kind === "answered") {
          one.read.value.close();
        }
      }
    }
  );
  const answered: KeeperConnection[] = [];
  const unanswered: UnansweredKeeper[] = [];
  for (const { endpoint, keeper, current, ...result } of settled) {
    const one = { endpoint, keeper, current };
    if ("refused" in result) {
      if (!nobodyThere(result.refused)) {
        unanswered.push({ ...one, why: reasonOf(result.refused) });
      }
      continue;
    }
    const { read } = result;
    switch (read.kind) {
      case "answered":
        answered.push({ ...one, client: read.value });
        break;
      case "unanswered":
        unanswered.push({
          ...one,
          why:
            read.reason === "timeout"
              ? `no welcome within ${read.after} ms`
              : "its connection ended before its welcome",
        });
        break;
      default:
        unhandled("read", read);
    }
  }
  try {
    return await use(answered, unanswered);
  } finally {
    for (const { client } of answered) {
      client.close();
    }
  }
}

/**
 * A fresh connection to every keeper there, the current one first, for one
 * reading of the whole machine ({@link withEachKeeper}); each is closed once
 * `use` has finished. One keeper there that could not be read makes the
 * reading unknown ({@link notKnown}), never a keeper read as holding nothing:
 * for what could take or end a session on it, or must know every keeper
 * (custody, a session's end on every keeper, an update's look at what the
 * new agent can speak to). So does one that runs while no socket of any is
 * found (removed, or in another runtime folder): only a machine where none
 * runs holds nothing, as a keeper's children end with it.
 */
export function withKeepers<T>(
  use: (keepers: KeeperConnection[]) => Promise<T>
): Promise<T> {
  return withEachKeeper(async (answered, unanswered) => {
    const unread = unanswered.map(({ endpoint, why }) => `${endpoint}: ${why}`);
    if (answered.length + unread.length === 0) {
      for (const pid of await keeperPids()) {
        unread.push(`it runs as process ${pid}, and its socket is not there`);
      }
    }
    if (unread.length > 0) {
      throw notKnown("what the keepers hold", unread);
    }
    return await use(answered);
  });
}
