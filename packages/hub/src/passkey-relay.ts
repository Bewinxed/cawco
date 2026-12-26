/**
 * Passkey relay routing: when a browser's page raises a passkey QR, the hub
 * picks which machines scan for the phone's BLE advert and tells dashboards
 * how it is going.
 *
 * The cascade:
 * 1. The computer the person is using (their latest input, notifications.ts)
 *    has BLE → scan there alone: their phone is with them.
 * 2. It has none, or can't scan (macOS keeps BLE from it, a tool is
 *    missing) → scan on their own machines (the ones they opted in to their
 *    presence) that have it.
 * 3. None of those either → scan on every online fleet machine that has it.
 * 4. No machine has BLE → tell the dashboard `no_ble`, which keeps the QR
 *    with the extension and phone guidance.
 * 5. An advert is caught → browsers.ts hands it to the take-over browsers;
 *    the one whose QR it answers says `captured`, and all scanning stops.
 * 6. Nothing heard while the QR lives ({@link PASSKEY_QR_TTL_MS}) → all
 *    scanning stops and the dashboard is told.
 *
 * The browser's own machine scans like any other: its passkey bridge, not
 * its Chromium, meets the phone, and hears of the advert only from here.
 */

import {
  type BrowserKey,
  PASSKEY_QR_TTL_MS,
  PASSKEY_SCAN_START,
  PASSKEY_SCAN_STOP,
  type PasskeyRelayStatus,
  type PasskeyScanArgs,
  type PasskeyStatusFrame,
} from "@cawco/core/browser";
import { Effect } from "effect";
import type { HubLifetimeShape, HubTimer } from "./lifetime";
import type { AgentAsk } from "./machine-answers";

/** A machine that scans for the phone. */
interface Scanner {
  id: string;
  name: string;
}

/** One relay attempt in flight, by browser key. */
interface RelayAttempt {
  /** The nearest machine macOS keeps BLE from: named to the person when no machine can scan, since they can allow it there. */
  denied?: Scanner;
  key: BrowserKey;
  /** The machines to scan on once none scanning now can, nearest the person first. */
  next: Scanner[][];
  /** The machines told to scan. */
  scanning: Scanner[];
  /** When its scan started. */
  startedAt: number;
  status: PasskeyRelayStatus;
  /** The timer that times the attempt out. */
  timer: HubTimer;
}

export interface PasskeyRelayDeps {
  /** Tells every dashboard something. */
  broadcast: (frame: PasskeyStatusFrame) => void;
  /** Sends a command to a machine's daemon. */
  call: AgentAsk;
  /** Whether the machine reported a BLE adapter (browsers.ts). */
  hasBle: (machineId: string) => boolean;
  lifetime: Pick<HubLifetimeShape, "after" | "cancel" | "fork">;
  /** The name a machine is called by. */
  machineName: (machineId: string) => string;
  /** The machines whose socket the hub holds now. */
  onlineMachines: () => string[];
  /** The computer the person is using now; null when they are away, on a phone, or on no known machine. */
  personAt: () => string | null;
  /** The machines the person opted in to their presence: where they are. */
  personMachines: () => Set<string>;
}

export const createPasskeyRelay = (deps: PasskeyRelayDeps) => {
  /** Relay attempts in flight, keyed by browser key. */
  const attempts = new Map<BrowserKey, RelayAttempt>();

  const tell = (
    key: BrowserKey,
    status: PasskeyRelayStatus,
    scanning: readonly { name: string }[] = []
  ): void => {
    deps.broadcast({
      kind: "passkey_status",
      key,
      status,
      ...(scanning.length > 0
        ? { scanningMachines: scanning.map((machine) => machine.name) }
        : {}),
    });
  };

  const stopOn = (machine: Scanner, key: BrowserKey): void => {
    deps.lifetime.fork(
      "passkey scan stopped",
      deps
        .call(machine.id, PASSKEY_SCAN_STOP, [
          { key } satisfies PasskeyScanArgs,
        ])
        .pipe(
          Effect.catchDefect((cause) =>
            Effect.sync(() =>
              console.info(
                `[passkey] stop-scan to ${machine.name} not delivered: ${String(cause)}`
              )
            )
          )
        )
    );
  };

  const stopScanning = (attempt: RelayAttempt): void => {
    deps.lifetime.cancel(attempt.timer);
    for (const machine of attempt.scanning) {
      stopOn(machine, attempt.key);
    }
  };

  /** Ends the attempt for `key`, if any, with `status` told to the dashboards. */
  const end = (key: BrowserKey, status: PasskeyRelayStatus): void => {
    const attempt = attempts.get(key);
    if (!attempt) {
      return;
    }
    attempts.delete(key);
    stopScanning(attempt);
    tell(key, status);
  };

  /** The machines with BLE in the order they are asked to scan: the computer the person is using, then their own, then every other online one. */
  const nearest = (): Scanner[][] => {
    const capable = deps
      .onlineMachines()
      .filter((machineId) => deps.hasBle(machineId))
      .map((machineId) => ({
        id: machineId,
        name: deps.machineName(machineId),
      }));
    const at = deps.personAt();
    const mine = deps.personMachines();
    const nearness = ({ id }: Scanner): number => {
      if (id === at) {
        return 0;
      }
      return mine.has(id) ? 1 : 2;
    };
    return [0, 1, 2]
      .map((step) => capable.filter((machine) => nearness(machine) === step))
      .filter((machines) => machines.length > 0);
  };

  /** `attempt`'s machines told to scan, and the dashboards which they are. */
  const scan = (attempt: RelayAttempt): void => {
    const { key, scanning } = attempt;
    for (const machine of scanning) {
      deps.lifetime.fork(
        "passkey scan started",
        deps
          .call(machine.id, PASSKEY_SCAN_START, [
            { key } satisfies PasskeyScanArgs,
          ])
          .pipe(
            Effect.tap((read) =>
              read.kind === "answered" && read.value.ok
                ? Effect.void
                : Effect.sync(() => {
                    console.info(
                      `[passkey] ${machine.name} does not scan: ${read.kind === "answered" ? read.value.error : "it did not answer"}`
                    );
                    passOn(machine.id, attempt);
                  })
            ),
            Effect.catchDefect((cause) =>
              Effect.sync(() => {
                console.info(
                  `[passkey] scan-start to ${machine.name} not delivered: ${String(cause)}`
                );
                passOn(machine.id, attempt);
              })
            )
          )
      );
    }
    tell(key, "scanning", scanning);
  };

  /**
   * `machineId` can't scan for `attempt`: the others scanning go on, else the
   * next nearest take over. With none left the person hears why, and a
   * machine macOS keeps BLE from goes on asking for it, since they can allow
   * it while the QR lives.
   */
  function passOn(machineId: string, attempt: RelayAttempt): void {
    const { denied, key, next, scanning } = attempt;
    const it = scanning.find(({ id }) => id === machineId);
    if (attempts.get(key) !== attempt || !it) {
      return;
    }
    const others = scanning.filter((machine) => machine !== it);
    const then = others.length > 0 ? others : next.shift();
    if (!then) {
      tell(key, denied ? "denied" : "no_ble", denied && [denied]);
      return;
    }
    stopOn(it, key);
    attempt.scanning = then;
    if (then === others) {
      tell(key, "scanning", others);
    } else {
      scan(attempt);
    }
  }

  return {
    /** Starts the cascade for `key`, whose browser raised a passkey QR. */
    start(key: BrowserKey): void {
      // One relay per browser at a time.
      const prior = attempts.get(key);
      if (prior) {
        attempts.delete(key);
        stopScanning(prior);
      }
      const [scanning, ...next] = nearest();
      if (!scanning) {
        tell(key, "no_ble");
        return;
      }
      const attempt: RelayAttempt = {
        key,
        next,
        scanning,
        startedAt: Date.now(),
        status: "scanning",
        timer: deps.lifetime.after(
          "passkey relay timed out",
          PASSKEY_QR_TTL_MS,
          () => end(key, "timeout")
        ),
      };
      attempts.set(key, attempt);
      scan(attempt);
    },

    /** `machineId`'s word on `key`: its ceremony's phone heard or its end, which stop every scan, or macOS refusing it Bluetooth. */
    heard(
      machineId: string,
      key: BrowserKey,
      status: PasskeyRelayStatus
    ): void {
      const attempt = attempts.get(key);
      if (status === "denied") {
        const machine = { id: machineId, name: deps.machineName(machineId) };
        if (attempt) {
          attempt.denied ??= machine;
          passOn(machineId, attempt);
        }
        return;
      }
      if (attempt) {
        attempts.delete(key);
        stopScanning(attempt);
      }
      tell(key, status);
    },

    /** The take-over of `key` ended, or its browser stopped: no more scanning. */
    stop(key: BrowserKey): void {
      const attempt = attempts.get(key);
      if (attempt) {
        attempts.delete(key);
        stopScanning(attempt);
      }
    },
  };
};
