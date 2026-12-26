/**
 * The repositories a machine asks about: an origin whose address another one
 * may stand at now (agent default-branch.ts `trustFetched`). The person is
 * told in Needs you, once for each, and there says whether it is still their
 * project; until then the machine goes on from the last commit it trusted. A
 * notice is about no session, and goes as soon as its machine asks no more.
 */
import type { FleetWatchNotice } from "@cawco/core/fleet-watch";
import {
  type ChangedOrigin,
  CONTROL_TRUST_ORIGIN,
} from "@cawco/core/origin-trust";
import { originTrustWords } from "@cawco/core/words/origin-trust";
import type { DbShape } from "./db";
import type { FleetWatch } from "./fleet-watch";
import type { MachineCall } from "./machine-answers";

export interface ChangedOriginsDeps {
  /** Runs a machine-scoped daemon function; throws the machine's own words. */
  readonly call: MachineCall;
  readonly db: Pick<DbShape, "keptWatchNotices">;
  readonly machineName: (machineId: string) => string;
  readonly watch: () => Pick<FleetWatch, "settle" | "tellYou"> | undefined;
}

export const createChangedOrigins = ({
  call,
  db,
  machineName,
  watch,
}: ChangedOriginsDeps) => {
  /** What stands where a notice names its session: the machine and its pool, one notice for each. */
  const keyOf = (machineId: string, { pool }: ChangedOrigin): string =>
    `origin:${machineId}:${pool}`;

  /** Whether `notice` asks of the repository that `one` is of: one whose id isn't known goes on under its first notice. */
  const asks = (notice: FleetWatchNotice, one: ChangedOrigin): boolean =>
    notice.origin?.pool === one.pool && notice.origin.id === one.id;

  /** Every origin `machineId` asks about, as its beat says: the notices are of those, and no other. */
  const heard = (machineId: string, asked: readonly ChangedOrigin[]): void => {
    const standing = db
      .keptWatchNotices()
      .filter((one) => one.machineId === machineId && one.origin !== null);
    for (const notice of standing) {
      if (!asked.some((one) => asks(notice, one))) {
        watch()?.settle(notice.id);
      }
    }
    for (const one of asked) {
      if (!standing.some((notice) => asks(notice, one))) {
        watch()?.tellYou(
          { id: keyOf(machineId, one), machineId, projectId: null },
          originTrustWords.title(one.origin, one.id),
          originTrustWords.body(one.origin),
          { cause: "origin", origin: one }
        );
      }
    }
  };

  /** The repository notice `noticeId` asks about is the same project, as the person says; false where no such notice stands. Throws the machine's words while it can't be told, or where it changed again. */
  const trust = async (noticeId: string): Promise<boolean> => {
    const notice = db.keptWatchNotices().find((one) => one.id === noticeId);
    if (!notice?.origin) {
      return false;
    }
    await call(notice.machineId, CONTROL_TRUST_ORIGIN, [notice.origin]);
    console.log(
      `[changed-origins] ${machineName(notice.machineId)}: ${notice.origin.origin} is the same project, as the person says`
    );
    watch()?.settle(notice.id);
    return true;
  };

  return { heard, trust };
};

export type ChangedOrigins = ReturnType<typeof createChangedOrigins>;
