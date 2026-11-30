/**
 * What the hub refused or held, as it says the same in its log and from the
 * same values: the log line is for people, this record for what checks the
 * hub (the end-to-end tests, probe specs). `hub-record.json` beside the hub's database
 * ({@link hubDbPath}): its latest {@link EVENTS_KEPT} events in order, each
 * with when it happened (`at`, ms since the epoch), written whole within
 * {@link WRITE_AFTER_MS} of each, one write at a time. A hub started again
 * goes on from what the one before it wrote.
 *
 * - `admission-held`: a machine's connection proved no key and is held for
 *   the person's Admit (hub-auth.ts `hold`); `quiet` when it came through
 *   its SSH add's forward, held unlisted until it proves the add's key.
 * - `frame-refused`: a machine's frame on a connection that is not its
 *   registered one, refused "register first" (server.ts).
 * - `request-refused`: a request the gate refused (hub-auth.ts), by its
 *   caller's kind and, for a machine, its id: what a machine's agent hears
 *   as a 401.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hubDbPath } from "@cawco/core/paths/hub";
import { writeStateFile } from "@cawco/core/state-file";
import { Context, Effect, Layer, Semaphore } from "effect";
import type { HubLifetimeShape } from "./lifetime";
import { HubLifetime } from "./lifetime";

/** The file beside the hub's database that holds {@link HubEvent}s. */
const HUB_RECORD_FILE = "hub-record.json";

/** How many of the latest events the record keeps. Ours: a run's worth of refusals, a beat's every 15 s for an hour. */
// @limit measured: 512 events held 12.7 days of the hub's refusals and holds on build-box (hub-record.json, 2026-11-13 to 2026-11-26)
const EVENTS_KEPT = 512;

/** How soon an event reaches the disk. Ours: a burst of refused frames is one write. */
const WRITE_AFTER_MS = 100;

export type HubEvent =
  | {
      readonly kind: "admission-held";
      readonly machineId: string;
      readonly quiet: boolean;
    }
  | {
      readonly kind: "frame-refused";
      readonly machineId: string;
      readonly verb: string;
    }
  | {
      readonly caller: string;
      readonly kind: "request-refused";
      readonly machineId: string | null;
      readonly method: string;
      readonly path: string;
    };

/** The record's path. */
const recordPath = (): string => join(dirname(hubDbPath()), HUB_RECORD_FILE);

/** What the hub before this one recorded, read once; none when there is none or it does not parse. */
const earlier = (): (HubEvent & { readonly at: number })[] => {
  try {
    const read: unknown = JSON.parse(readFileSync(recordPath(), "utf8"));
    return Array.isArray(read) ? read : [];
  } catch {
    return [];
  }
};

/** Adds an event to the record. */
export type RecordHubEvent = (event: HubEvent) => void;

/**
 * The hub's record, written on its lifetime: each event added is written
 * soon ({@link WRITE_AFTER_MS}); a write that fails is said, never thrown.
 * The timer gathers a burst into one write, and its run forks that write;
 * writes go one at a time in the order their timers ran, so the newest
 * text is the last to land.
 */
const make = (
  lifetime: Pick<HubLifetimeShape, "after" | "fork">
): RecordHubEvent => {
  let events: (HubEvent & { readonly at: number })[] | undefined;
  let writing = false;
  /** One write at a time, first asked first written. */
  const writes = Semaphore.makeUnsafe(1);
  return (event) => {
    events ??= earlier();
    events.push({ ...event, at: Date.now() });
    if (events.length > EVENTS_KEPT) {
      events.splice(0, events.length - EVENTS_KEPT);
    }
    if (writing) {
      return;
    }
    writing = true;
    lifetime.after("hub record written", WRITE_AFTER_MS, () => {
      writing = false;
      const text = `${JSON.stringify(events)}\n`;
      const path = recordPath();
      lifetime.fork(
        "hub record written",
        writes
          .withPermit(
            Effect.tryPromise({
              try: () => writeStateFile(path, text),
              catch: (error) => error,
            })
          )
          .pipe(
            Effect.catch((error) =>
              Effect.sync(() =>
                console.warn(
                  `[hub] ${path} could not be written: ${error instanceof Error ? error.message : String(error)}`
                )
              )
            )
          )
      );
    });
  };
};

/**
 * What `make` makes, as one of the hub's services: built once, from its
 * layer, by `createServer` (hub-layer.ts).
 */
export class HubRecord extends Context.Service<HubRecord, RecordHubEvent>()(
  "HubRecord"
) {}

export const HubRecordLayer = Layer.effect(HubRecord)(
  Effect.gen(function* () {
    return make(yield* HubLifetime);
  })
);
