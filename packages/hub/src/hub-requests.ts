/**
 * What a command on the hub's own machine asks the running hub for (cli
 * hub-request.ts): `cawco pairing off`, and `cawco open`'s way in for a
 * browser. The command leaves a request in the folder kept for them beside
 * the hub's database (core paths/hub.ts `hubRequestsDir`, the user's own
 * 0600 file, the same reach as the database itself), and the hub does it on
 * its own connection and answers. While the hub runs, only it writes its
 * database (db/wal.ts); a stopped hub's the command writes itself, under the
 * hub's lock.
 *
 * The folder is watched, and read once as the watch starts: a request left
 * while no hub ran is taken then. A request is taken by removing it, so two
 * looks at the folder take it once. Answers a command never read are cleared
 * as the watch starts.
 */
import { mkdirSync, readdirSync, rmSync, unlinkSync, watch } from "node:fs";
import { join } from "node:path";
import { isGone } from "@cawco/core/absent";
import {
  HUB_ANSWER,
  HUB_REQUEST,
  type HubRequestAnswer,
  type HubRequestKind,
  hubAnswerPath,
  hubRequestsDir,
} from "@cawco/core/paths/hub";
import { writeStateFileSync } from "@cawco/core/state-file";
import type { HubLifetimeShape } from "./lifetime";

/** The request at `path` taken: true when this look removed it, false when another already had. */
const taken = (path: string): boolean => {
  try {
    unlinkSync(path);
    return true;
  } catch (error) {
    if (isGone(error)) {
      return false;
    }
    throw error;
  }
};

/** What each request does, and what its answer carries. */
export type HubRequestActs = Record<HubRequestKind, () => { token?: string }>;

/**
 * Watches `dbPath`'s {@link hubRequestsDir} for requests until `lifetime`
 * closes; each one runs its act and is answered.
 */
export const watchHubRequests = (
  dbPath: string,
  acts: HubRequestActs,
  lifetime: HubLifetimeShape
): void => {
  const dir = hubRequestsDir(dbPath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(dir)) {
    if (HUB_ANSWER.test(name)) {
      rmSync(join(dir, name), { force: true });
    }
  }
  const look = (): void => {
    for (const name of readdirSync(dir)) {
      const [, kind, id] = HUB_REQUEST.exec(name) ?? [];
      if (!(kind && id && taken(join(dir, name)))) {
        continue;
      }
      let answer: HubRequestAnswer;
      try {
        answer = { ok: true, ...acts[kind as HubRequestKind]() };
        console.log(`[hub] a command on this machine asked for ${kind}: done`);
      } catch (error) {
        answer = {
          error: error instanceof Error ? error.message : String(error),
        };
        console.error(
          `[hub] a command on this machine asked for ${kind}: ${answer.error}`
        );
      }
      writeStateFileSync(hubAnswerPath(dbPath, id), JSON.stringify(answer), {
        mode: 0o600,
      });
    }
  };
  // A look that throws (the folder unreadable, an answer unwritable) is said,
  // and the hub goes on: the command waiting on it says it had no answer.
  const lookSaid = (): void => {
    try {
      look();
    } catch (error) {
      console.error(
        `[hub] reading the requests in ${dir} failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };
  const watcher = watch(dir, lookSaid);
  watcher.unref();
  lifetime.onClose(() => watcher.close());
  lookSaid();
};
