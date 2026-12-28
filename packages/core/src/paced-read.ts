/**
 * A read of something the network holds, kept current: read again `everyMs`
 * after one that succeeded, and by core's Backoff after one that failed, so a
 * process that started before its network was up is current within minutes of
 * its return. It holds no timer: whoever keeps it asks every minute or so,
 * and when a read is due is decided here alone.
 */
import { Backoff } from "./backoff";
import { HOUR_MS, MINUTE_MS } from "./time";

/** What an ask came to: no read was due, one succeeded, or one failed with what it threw. */
export type PacedRead<T> =
  | { kind: "failed"; error: unknown }
  | { kind: "not-due" }
  | { kind: "read"; value: T };

/** `read`, asked at will and run only when due; it throws when it read nothing. */
export const pacedRead = <T>(
  everyMs: number,
  read: () => Promise<T>
): (() => Promise<PacedRead<T>>) => {
  /** When the next read is due, epoch ms. */
  let due = 0;
  const tries = new Backoff({
    firstMs: MINUTE_MS,
    mostMs: HOUR_MS,
    giveUp: {
      never:
        "a machine back on its network is current again with nobody asking, at one request an hour until then",
    },
  });
  return async () => {
    if (Date.now() < due) {
      return { kind: "not-due" };
    }
    try {
      const value = await read();
      tries.succeeded();
      due = Date.now() + everyMs;
      return { kind: "read", value };
    } catch (error) {
      const step = tries.failed();
      due =
        step.kind === "wait" ? Date.now() + step.ms : Number.POSITIVE_INFINITY;
      return { kind: "failed", error };
    }
  };
};
