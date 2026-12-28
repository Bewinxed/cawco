/**
 * A workspace's door to GitHub's API: the one place its `gh` reaches GitHub
 * through, on the host, so no GitHub token ever enters its boundary.
 *
 * Every workspace's commands run with a gh config dir of their own
 * (boundary/exec.ts `commandEnv`), whose `http_unix_socket` names this door and
 * whose login is a placeholder. gh then sends every request over the socket
 * in the clear: go-gh reads `http_unix_socket` from gh's config when no
 * socket is passed (pkg/api/client_options.go `resolveOptions`), and dials
 * the socket for TLS too (`DialTLSContext: dial`, pkg/api/http_client.go).
 * Each request goes on to GitHub with the host's own token in place of the
 * placeholder. The door forwards gh's requests as they came (it is gh's
 * transport, not a client of its own), to GitHub's hosts alone, never
 * following a redirect itself, and signs in only to its API hosts. A process
 * that speaks to the socket by hand goes out the same way, and the token
 * stays on this side.
 *
 * A write it signs is judged first, as a push at the git door is
 * (forge-judge.ts): one that puts commits on a branch goes on as it was
 * judged, or is refused in words that gh prints, as is one that nothing knows.
 * A read is not judged, as a fetch is not.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { workspaceDoorDir } from "@cawco/core/paths/workspace";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { Effect, Exit, Scope } from "effect";
import { runPromise, runSync } from "./daemon-runtime";
import { judgedWrite } from "./forge-judge";
import { hostGhToken } from "./host-gh";
import { socketPlace } from "./tool-door";

/** Workspace `id`'s GitHub door. */
export const githubDoorOf = (id: string): string =>
  join(workspaceDoorDir(id), "github.sock");

/** The hosts the door forwards to: GitHub's own, and where its downloads redirect. */
const FORWARDED =
  /^(?:(?:api|uploads|codeload)\.)?github\.com$|\.githubusercontent\.com$/u;

/**
 * Where a run's logs and artifacts are read from, by a signed address GitHub's
 * API redirects to (its `/meta`, `domains.actions_inbound`): only ever read.
 */
const RUN_RESULTS = /^productionresultssa\d{1,2}\.blob\.core\.windows\.net$/u;

/** Request headers never forwarded: the placeholder login, the hop's own, and one that has GitHub take a call for another than it is judged as. */
const DROPPED_REQUEST = [
  "authorization",
  "host",
  "connection",
  "content-length",
  "accept-encoding",
  "proxy-authorization",
  "x-http-method-override",
];
/** Answer headers that describe the hop, not the body handed back (fetch has decoded it). */
const DROPPED_ANSWER = [
  "content-encoding",
  "content-length",
  "transfer-encoding",
];

/** GitHub's API hosts, the ones the door signs in to. */
const GITHUB_API: ReadonlySet<string> = new Set([
  "api.github.com",
  "uploads.github.com",
]);

/** A `:port` after a host. */
const PORT = /:\d+$/u;

/** A request that only reads. */
const isRead = ({ method }: Request): boolean =>
  method === "GET" || method === "HEAD";

/** The request sent on to `host`: the placeholder login dropped, the host's token on an API host, no redirect followed; with `judged` for its body and no query, where it has one. */
const forward = async (
  request: Request,
  host: string,
  url: URL,
  token: string | undefined,
  judged?: string
): Promise<Response> => {
  const headers = new Headers(request.headers);
  for (const name of DROPPED_REQUEST) {
    headers.delete(name);
  }
  if (token) {
    headers.set("authorization", `token ${token}`);
  }
  if (judged !== undefined) {
    headers.set("content-type", "application/json; charset=utf-8");
  }
  const search = judged === undefined ? url.search : "";
  const answer = await fetch(`https://${host}${url.pathname}${search}`, {
    method: request.method,
    headers,
    body: isRead(request) ? undefined : (judged ?? request.body),
    redirect: "manual",
  });
  const out = new Headers(answer.headers);
  for (const name of DROPPED_ANSWER) {
    out.delete(name);
  }
  return new Response(answer.body, {
    status: answer.status,
    statusText: answer.statusText,
    headers: out,
  });
};

/** What the door itself answers, in GitHub's form, so that gh prints it. */
const refusal = (message: string, status = 403): Response =>
  Response.json({ message }, { status });

/** One request through the door: forwarded to a GitHub host, with the host's token to its API once it is judged; refused for any other. */
const serve = async (
  workspace: WorkspaceRef,
  request: Request
): Promise<Response> => {
  const url = new URL(request.url);
  const host = (request.headers.get("host") ?? url.host)
    .replace(PORT, "")
    .toLowerCase();
  if (RUN_RESULTS.test(host) && isRead(request)) {
    return forward(request, host, url, undefined);
  }
  if (!FORWARDED.test(host)) {
    return refusal(
      `cawco: ${host} is not GitHub, so this workspace's GitHub door does not reach it.`
    );
  }
  const token = GITHUB_API.has(host) ? await hostGhToken() : undefined;
  if (token === undefined || isRead(request)) {
    return forward(request, host, url, token);
  }
  const judged = await runPromise(
    judgedWrite(workspace, token, {
      method: request.method,
      text: () => request.text(),
      url,
    }),
    { signal: request.signal }
  );
  return judged.kind === "refused"
    ? refusal(judged.why)
    : forward(request, host, url, token, judged.body);
};

/** Each workspace's door, by its id: the scope that holds its listener. */
const doors = new Map<string, Scope.Closeable>();

/** Serves `workspace`'s GitHub door, once per agent: a socket an earlier agent left is replaced. */
export const openGithubDoor = async (
  workspace: WorkspaceRef
): Promise<void> => {
  const { id } = workspace;
  if (doors.has(id)) {
    return;
  }
  const path = githubDoorOf(id);
  await socketPlace(path, "the workspace's GitHub door");
  await rm(path, { force: true });
  const scope = Scope.makeUnsafe();
  // The listener is held by the door's scope: closing it stops serving.
  runSync(
    Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          unix: path,
          fetch: (request) =>
            serve(workspace, request).catch((error: unknown) =>
              refusal(
                `cawco: this workspace's GitHub door could not reach GitHub: ${error instanceof Error ? error.message : String(error)}`,
                502
              )
            ),
        })
      ),
      (server) => Effect.promise(() => server.stop(true))
    ).pipe(Scope.provide(scope))
  );
  doors.set(id, scope);
};

/** Stops serving workspace `id`'s GitHub door. */
export const closeGithubDoor = async (id: string): Promise<void> => {
  const scope = doors.get(id);
  doors.delete(id);
  if (scope) {
    // The promise edge of the door's close.
    await runPromise(Scope.close(scope, Exit.void));
  }
  await rm(githubDoorOf(id), { force: true });
};
