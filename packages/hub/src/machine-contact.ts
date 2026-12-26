/**
 * Whether a machine answers now, read off its last word. Two spans of the
 * same silence: past the first it is QUIET, and offline everywhere; past the
 * second, with sessions on it, it is LOST, and the person is told.
 *
 * QUIET. A machine asleep keeps its connection open: nothing closes it, and
 * the hub read "holds its socket" as "answers", so it asked a sleeping laptop
 * and waited (2026-12-15, a Mac asleep: answers came 1 to 7 minutes late, at
 * its next short wake). One silent for {@link RECONNECTING_MS}, the time a
 * machine whose connection closed is given to come back, has its connection
 * ended by the hub, so all that follows is what follows any connection's end,
 * its window already spent. Several of the peer's own beats missed is how
 * others judge it too: Kubernetes marks a node unhealthy 50 s after its last
 * word (nodelifecycle `NodeMonitorGracePeriod`), and Phoenix closes a socket
 * silent for 60 s, two of its client's 30 s heartbeats (endpoint.ex `:timeout`).
 *
 * BACK. A sleeping laptop wakes for seconds at a time and connects each time.
 * So the connection a quiet machine comes back on is held, nothing sent to it
 * and nothing shown, until words have come on it for {@link STEADY_MS}; then
 * it is closed for the agent to connect again, as an admitted one is (server.ts
 * `holdWaiting`), and that register is its return, read fresh.
 *
 * LOST: the one rule a person hears "didn't answer" by (core
 * words/contact.ts). Word from it is what its registered
 * connection carries, as the hub's socket takes it: every frame as it
 * arrives, before the socket's inbox works it (wire-socket.ts
 * `receiveFrame`), and every ping its agent sends each 15 s (agent
 * daemon.ts, the link's deadline), which waits behind no message on either
 * side. Its heartbeat also says whether sessions run there. A machine heard
 * from during this hub's run, with sessions on it at its last beat, that
 * has sent nothing for {@link MACHINE_LOST_MS} (its agent's loop held, or
 * its link gone) is lost: said once, in the log, as Needs you's item and as
 * one push. Its next frame or ping ends it, and the item and push come
 * down. The same rule for every machine, the hub's own included; its words
 * for the hub's own name the agent, not the machine (core `contactWords`).
 *
 * A heartbeat is not the measure: it is a message, composed from reads of
 * the machine's sessions and queued behind every message before it, and
 * worked here behind every frame before it in the socket's inbox. On a
 * loaded machine it comes late while the agent's loop turns and its pings
 * arrive on time.
 *
 * Silence is counted in the hub's awake time (core awake-time.ts): a hub
 * whose machine slept, or whose loop was held, calls no machine silent for
 * that time. The first look after it judges nothing, since what the machines
 * sent meanwhile still lies unread in their sockets (Bun runs a held loop's
 * timers before it reads them, wire-socket.ts `caughtUp`).
 *
 * Never a read: one ask a machine was slow to answer is said to whoever
 * asked and in the log, and decides nothing here (2026-10-20, build-box: a
 * 10 s transcript read of the hub's own machine, missed three times, reached
 * the owner as a fleet-watch notice; 2026-10-23, 1,433 such misses in an
 * hour while the machine beat on).
 *
 * A machine not heard from since the hub started is offline on the board,
 * not lost: nothing of this run waits on it.
 */
import { AwakeTime } from "@cawco/core/awake-time";
import { QUIET_MS } from "@cawco/core/bounded";
import { RECONNECTING_MS } from "@cawco/core/handover";
import { contactWords, MACHINE_LOST_MS } from "@cawco/core/words/contact";
import type { HubLifetimeShape } from "./lifetime";

/** How often silence is looked at: the span is met within this much. */
const LOOK_MS = 5000;

/**
 * How long words must come on a quiet machine's new connection before it is
 * back. Our choice: longer than a laptop's wake of a few seconds, and short of
 * the agent's first ping, 15 s after it connected, which so is what ends it.
 */
const STEADY_MS = 10_000;

interface Heard {
  /** ms epoch of its last word. */
  at: number;
  /** The same moment in the hub's awake time: what silence is counted from. */
  awakeAt: number;
  /** Its last heartbeat listed sessions running there. */
  holds: boolean;
}

/** A machine whose connection the hub ended for its silence, until it is back. */
interface Quiet {
  /** The connection it is coming back on, and its words there in awake time: the first of an unbroken run, and the last. */
  returning?: { first: number; last: number; socketId: string };
  /** ms epoch of its last word before. */
  since: number;
}

export interface MachineContactDeps {
  /** It is heard from again: its item and push come down. */
  readonly back: (machineId: string) => void;
  /** Ends its registered connection: it went quiet. */
  readonly cut: (machineId: string) => void;
  readonly lifetime: HubLifetimeShape;
  /** Whether the hub holds a registered connection of it. */
  readonly linked: (machineId: string) => boolean;
  /** The machine has been lost since `since` (ms epoch): its item and push. */
  readonly lost: (machineId: string, since: number) => void;
  /** A machine as a sentence names it. */
  readonly name: (machineId: string) => string;
}

export const createMachineContact = (deps: MachineContactDeps) => {
  const heard = new Map<string, Heard>();
  /** Lost machines, by id: since when nothing came from them. */
  const lost = new Map<string, number>();
  const quiet = new Map<string, Quiet>();

  const awake = new AwakeTime().start();
  deps.lifetime.onClose(() => awake.stop());
  /** The hub's awake time now, a sleep that just ended taken out. */
  const awakeNow = (): number => {
    awake.look();
    return awake.awakeNow();
  };

  let sleptBefore = 0;
  deps.lifetime.every("machine contact look", LOOK_MS, () => {
    const now = awakeNow();
    if (awake.sleptMs !== sleptBefore) {
      sleptBefore = awake.sleptMs;
      return;
    }
    for (const [machineId, last] of heard) {
      const silentMs = now - last.awakeAt;
      if (silentMs >= RECONNECTING_MS && deps.linked(machineId)) {
        quiet.set(machineId, { since: last.at });
        console.warn(
          `[machines] ${deps.name(machineId)} has sent nothing for ${Math.round(silentMs / 1000)} s: it is offline until it answers again`
        );
        deps.cut(machineId);
      }
      if (silentMs >= MACHINE_LOST_MS && last.holds && !lost.has(machineId)) {
        lost.set(machineId, last.at);
        console.warn(
          `[machines] ${deps.name(machineId)} has sent nothing for ${Math.round(silentMs / 1000)} s with sessions on it: ${contactWords.lostLogged}`
        );
        deps.lost(machineId, last.at);
      }
    }
  });

  return {
    /**
     * A register taken, or a frame or a ping from the machine's registered
     * connection. `holds`, from a heartbeat: whether sessions run there;
     * anything else keeps what the last beat said.
     */
    heard(machineId: string, holds?: boolean): void {
      const now = Date.now();
      const before = heard.get(machineId);
      heard.set(machineId, {
        at: now,
        awakeAt: awakeNow(),
        holds: holds ?? before?.holds ?? false,
      });
      const since = lost.get(machineId);
      if (since === undefined) {
        return;
      }
      lost.delete(machineId);
      console.info(
        `[machines] ${deps.name(machineId)} ${contactWords.backLogged} ${Math.round((now - since) / 1000)} s: its notice is down`
      );
      deps.back(machineId);
    },

    /**
     * A register on `socketId`, its key proven: whether it is held, its
     * machine quiet and not yet back.
     */
    holdsReturn(machineId: string, socketId: string): boolean {
      const one = quiet.get(machineId);
      if (!one) {
        return false;
      }
      if (one.returning?.socketId !== socketId) {
        const now = awakeNow();
        one.returning = { socketId, first: now, last: now };
        console.info(
          `[machines] ${deps.name(machineId)} connected after its silence: it is online once it has kept answering for ${STEADY_MS / 1000} s`
        );
      }
      return true;
    },

    /** Whether `socketId` is the connection a quiet machine is held on. */
    returningOn: (machineId: string, socketId: string): boolean =>
      quiet.get(machineId)?.returning?.socketId === socketId,

    /**
     * A frame or a ping on a connection that is not its machine's registered
     * one: whether it makes a quiet machine back. A gap past the fleet's
     * quiet spell is another sleep, and the count begins again.
     */
    backBy(machineId: string, socketId: string): boolean {
      const returning = quiet.get(machineId)?.returning;
      if (returning?.socketId !== socketId) {
        return false;
      }
      const now = awakeNow();
      if (now - returning.last >= QUIET_MS) {
        returning.first = now;
      }
      returning.last = now;
      if (now - returning.first < STEADY_MS) {
        return false;
      }
      quiet.delete(machineId);
      return true;
    },

    /** When a quiet machine was last heard (ms epoch); undefined for one that is not. */
    quietSince: (machineId: string): number | undefined =>
      quiet.get(machineId)?.since,

    /** Since when the machine has been lost (ms epoch); null while it answers. */
    lostAt: (machineId: string): number | null => lost.get(machineId) ?? null,

    /** The machine left the fleet: nothing more is said of it. */
    forget(machineId: string): void {
      heard.delete(machineId);
      quiet.delete(machineId);
      if (lost.delete(machineId)) {
        deps.back(machineId);
      }
    },
  };
};
