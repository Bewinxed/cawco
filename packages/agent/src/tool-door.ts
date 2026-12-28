/**
 * A workspace's door to the hub's tools. A command inside a workspace's
 * boundary reaches none of the owner's machines, the hub among them (it has
 * no auth guard of its own: "The tailnet is the perimeter", PRODUCT.md), yet
 * `cawco tools` and `cawco tool` must keep working there. So the agent serves
 * one unix socket per workspace, in its door dir, which a command reads
 * (`workspaceDoorDir`), and forwards exactly the hub's two tool routes
 * through it: `GET /api/delegation/tools` and `POST
 * /api/delegation/call/:instanceId`, the session's `Authorization: Bearer`
 * credential passed through, so the hub resolves the session and its role as
 * it does over MCP. Anything else is answered 403. The executor names the
 * socket to every command (`CAWCO_TOOL_SOCKET`).
 *
 * Two more are the agent's own: `POST` {@link REFRESH_ROUTE} (`cawco
 * refresh`), the workspace's view of its folder read again (layer.ts
 * `freshenView`), and `POST` {@link STORIES_ROUTE}, its story files brought
 * up to its code, which its `git` asks as it moved it (worktree-guard.ts
 * `gitShim`).
 */
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { makeSocketFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { darwinSocketRoot } from "@cawco/core/paths/roots";
import {
  socketPathProblem,
  workspaceDoorDir,
} from "@cawco/core/paths/workspace";
import { ownSocketRoot } from "@cawco/core/socket-root";
import { folderViewWords } from "@cawco/core/words/folder-view";
import { REFRESH_ROUTE, STORIES_ROUTE } from "@cawco/core/workspace/controls";
import { Effect, Exit, Scope } from "effect";
import { runPromise, runSync } from "./daemon-runtime";
import { harnessMcpUrl } from "./delegation";
import { freshenView } from "./layer";
import { fromPromise } from "./rejected";
import { storiesFollow } from "./ui-mocks";

/** A workspace's door socket. */
export const toolDoorOf = (id: string): string =>
  join(workspaceDoorDir(id), "tools.sock");

/**
 * A workspace socket's place: refused up front when its path is longer than
 * a unix socket's holds (the listen would fail, or bind a cut name that no
 * caller reaches), and its dir made (0700, as a runtime dir is), on macOS in
 * this user's own socket root (core socket-root.ts `ownSocketRoot`).
 */
export const socketPlace = async (
  path: string,
  what: string
): Promise<void> => {
  const problem = socketPathProblem(path, what);
  if (problem) {
    throw new Error(problem);
  }
  if (
    process.platform === "darwin" &&
    path.startsWith(`${darwinSocketRoot()}/`)
  ) {
    ownSocketRoot();
  }
  await makeSocketFolder(dirname(path));
};

/** Bun's server option that lifts the idle limit; bun-types 1.4.2 declares `idleTimeout` for host:port servers alone, so a unix server takes it from an untyped object. */
const NO_IDLE_LIMIT: object = { idleTimeout: 0 };

/** A door socket's place ({@link socketPlace}), with a socket an earlier agent left removed. */
export const prepareDoor = async (path: string): Promise<void> => {
  await socketPlace(path, "the workspace door");
  await rm(path, { force: true });
};

const CALL = /^\/api\/delegation\/call\/[^/]+$/u;

const refused = (): Response =>
  new Response(
    "cawco: a workspace reaches the hub only for its tools (GET /api/delegation/tools, POST /api/delegation/call/:instanceId)\n",
    { status: 403 }
  );

/** Workspace `id`'s view of its folder read again, in words. */
const refresh = async (id: string): Promise<Response> => {
  try {
    return new Response(
      (await freshenView(id))
        ? folderViewWords.refreshed
        : folderViewWords.nothing
    );
  } catch (error) {
    return new Response(
      folderViewWords.failed(
        error instanceof Error ? error.message : String(error)
      ),
      { status: 500 }
    );
  }
};

/** What workspace `id`'s door answers: its own routes, a request forwarded as the hub's route takes it, or nothing. */
const forward = async (id: string, request: Request): Promise<Response> => {
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === REFRESH_ROUTE) {
    return await refresh(id);
  }
  if (request.method === "POST" && url.pathname === STORIES_ROUTE) {
    return new Response(await storiesFollow(id));
  }
  const lists =
    request.method === "GET" && url.pathname === "/api/delegation/tools";
  const calls = request.method === "POST" && CALL.test(url.pathname);
  if (!(lists || calls)) {
    return refused();
  }
  const authorization = request.headers.get("authorization");
  const answer = await fetch(harnessMcpUrl(`${url.pathname}${url.search}`), {
    method: request.method,
    headers: {
      ...(calls ? { "content-type": "application/json" } : {}),
      ...(authorization ? { authorization } : {}),
    },
    ...(calls ? { body: await request.text() } : {}),
    // An admin write waits for the person to approve it.
    timeout: false,
  });
  return new Response(answer.body, {
    status: answer.status,
    headers: {
      "content-type": answer.headers.get("content-type") ?? "text/plain",
    },
  });
};

/** Each workspace's door, held in a scope of its own: closing it stops the server and removes its socket. */
const doors = new Map<string, Scope.Closeable>();
/** Each workspace's door opens and closes one after another: two opens side by side would each serve the socket, the later removing the earlier's. */
const turns = makeKeyedLock<string>();

/** Workspace `id`'s door served at `path`, in the scope it is opened in. */
const serveDoor = (id: string, path: string) =>
  Effect.acquireRelease(
    Effect.try({
      try: () =>
        Bun.serve({
          unix: path,
          // No idle limit: a call answers when its tool does, and an admin write
          // waits for the person to approve it. Bun cuts a unix socket's request
          // at its 10 s default too ("Bun.serve() timed out a request after 10
          // seconds", measured on Bun 1.4.2; `server.timeout(request, 0)` does not
          // lift it), while bun-types 1.4.2 declares `idleTimeout` for host:port
          // servers alone, so it goes in untyped.
          ...NO_IDLE_LIMIT,
          fetch: (request) =>
            forward(id, request).catch(
              (error: unknown) =>
                new Response(
                  `cawco: the hub's tools could not be reached: ${error instanceof Error ? error.message : String(error)}\n`,
                  { status: 502 }
                )
            ),
        }),
      catch: (error) => error,
    }),
    (server) =>
      fromPromise(async () => {
        await server.stop(true);
        await rm(path, { force: true });
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning(
            `[tool-door] ${path} was not taken down: ${error.message}`
          )
        )
      )
  );

/**
 * Serves workspace `id`'s door, once per agent ({@link prepareDoor}: a socket
 * an earlier agent left is replaced, and the dir it lies in is made).
 */
export const openToolDoor = (id: string): Promise<string> => {
  const path = toolDoorOf(id);
  return turns.run(id, async () => {
    if (doors.has(id)) {
      return path;
    }
    await prepareDoor(path);
    const scope = runSync(Scope.make());
    // The promise edge of `serveDoor`, in the door's own scope.
    await runPromise(
      serveDoor(id, path).pipe(
        Scope.provide(scope),
        Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause)))
      )
    );
    doors.set(id, scope);
    return path;
  });
};

/** Stops serving workspace `id`'s door. */
export const closeToolDoor = (id: string): Promise<void> =>
  turns.run(id, async () => {
    const scope = doors.get(id);
    doors.delete(id);
    if (scope) {
      // The promise edge of closing the door's scope, its socket removed with it.
      await runPromise(Scope.close(scope, Exit.void));
      return;
    }
    await rm(toolDoorOf(id), { force: true });
  });
