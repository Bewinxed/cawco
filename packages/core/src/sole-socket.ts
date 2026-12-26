/**
 * A unix socket one process holds alone, at a path others could name: the
 * agent's credential socket, which is also its claim to the machine's socket
 * folder (agent hub-git.ts `serveHubCredential`), and the preview server's.
 * On 2026-12-15 a scratch agent removed and bound the installed agent's
 * credential socket, then took the path away as it was cleaned up: git's
 * pulls and pushes to the hub failed from the terminal until a restart.
 *
 * - A path something listens on is refused, by an error that names who, and
 *   left as it is. The holder says who it is to a `GET /`.
 * - A path nothing listens on (its holder crashed, or was killed) is cleared
 *   and bound, so no crash blocks a start.
 * - On letting go, the socket is removed only while it is still this one.
 *
 * bind(2) itself settles who comes first: it fails with EADDRINUSE while any
 * file is at the path. Only a file no one listens on is ever removed, looked
 * at and removed under its folder's lock (flock.ts), so of two processes
 * clearing one dead socket the later looks at what the first has bound.
 */
import { statSync } from "node:fs";
import { chmod, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { errnoCode } from "./absent";
import { readWhileLive } from "./bounded";
import { lockWhenFree, openDirLock, unlock } from "./flock";
import { answers } from "./keepers";
import { ownSocketsBy } from "./paths/hub";
import { cawcoDataDir } from "./paths/roots";
import { runtimeVersion } from "./runtime";

/**
 * What the agent says as it says who it is, in {@link ANSWERS_HEADER}: that
 * it answers the hook of each Codex session it holds. A process outlives its
 * agent, and the build that takes it back may be an earlier one, as an
 * update is undone. 0.1.21 and earlier answer no such hook, and say who they
 * are without this, by which the hook knows not to wait for them (agent
 * harnesses/codex-hook.ts). So every later build says it.
 */
export const ANSWERS_CODEX_HOOK = "codex-hook";

/** The header a holder says in what else it answers. */
export const ANSWERS_HEADER = "x-cawco-answers";

/** Another process listens on the socket at `path`: its message names that process, as it says itself (`holder`). */
export class SocketHeld extends Error {
  constructor(path: string, who: string, holder: string | undefined) {
    super(
      `another CawCo ${who} is running and holds ${path}: ${holder ?? `one that does not say which it is (\`lsof ${path}\` names its process)`}. This one did not start and left that socket as it is: stop the other, or start this one with ${ownSocketsBy()} of its own`
    );
    this.name = "SocketHeld";
  }
}

/** Who holds the socket at `path`, in its own words; undefined from one that does not say (a build from before it did). */
const holderOf = async (path: string): Promise<string | undefined> => {
  const read = await readWhileLive(async (signal) => {
    const answer = await fetch("http://cawco/", { unix: path, signal });
    return answer.ok ? (await answer.text()).trim() : undefined;
  }).catch(() => undefined);
  return read?.kind === "answered" ? read.value : undefined;
};

/** Removes the socket at `path` when nothing listens on it; throws {@link SocketHeld} when something does, or did not say within its bound. */
const clearDead = async (path: string, who: string): Promise<void> => {
  const lock = openDirLock(dirname(path));
  try {
    await lockWhenFree(lock);
    const listening = await answers(path);
    if (listening.kind === "unanswered" || listening.value) {
      throw new SocketHeld(path, who, await holderOf(path));
    }
    await rm(path, { force: true });
  } finally {
    unlock(lock);
  }
};

/**
 * Serves the unix socket at `path` (0600; its folder is there already) as
 * the one process that does, or throws {@link SocketHeld}. `who` is what
 * this process is, as a person reads it ("agent"). A `GET` is answered with
 * who holds the socket, under `headers` where it says more of itself, any
 * other request by `answer`. Answers what lets it go.
 */
export const serveSoleSocket = async (
  path: string,
  who: string,
  answer: (request: Request) => Response | Promise<Response>,
  headers: Readonly<Record<string, string>> = {}
): Promise<() => Promise<void>> => {
  const holder = `CawCo ${runtimeVersion}'s ${who}, process ${process.pid}, data folder ${cawcoDataDir()}\n`;
  const bind = (): ReturnType<typeof Bun.serve> | undefined => {
    try {
      return Bun.serve({
        unix: path,
        fetch: (request) =>
          request.method === "GET"
            ? new Response(holder, { headers })
            : answer(request),
      });
    } catch (error) {
      if (errnoCode(error) === "EADDRINUSE") {
        return;
      }
      throw error;
    }
  };
  let server = bind();
  while (!server) {
    await clearDead(path, who);
    server = bind();
  }
  const bound = server;
  await chmod(path, 0o600);
  const { ino } = statSync(path);
  return async () => {
    // Bun removes the file at the path as the server stops, whoever's it is
    // by then; one that is no longer this server's is left to its holder.
    if (statSync(path, { throwIfNoEntry: false })?.ino === ino) {
      await bound.stop(true);
    }
  };
};
