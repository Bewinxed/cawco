/**
 * The project's own server, for what a story asks of it (an app route a
 * story frames, an endpoint it posts to, a path that is no route at all),
 * in a process of its own.
 *
 * Vite's dev server answers a page's modules, files and assets itself; what
 * it leaves goes to the project's own middleware, SvelteKit's handler on
 * the dashboard. Run on the stage, that handler's first answer compiled and
 * started the whole app's server on the stage's one thread: 15 s of its
 * CPU (9 s to the dashboard's first 404), taken while the person's graph
 * opened, since SessionPane frames an app route as it draws. Here a child
 * (the project's own Vite, from its own config, started from this host's
 * file as `CAWCO_STAGE_APP=1`) answers all of it, and the stage relays the
 * request there and goes on serving. It starts at the first such request,
 * so a graph that asks for none costs nothing, and ends with the stage. The
 * pages it renders load their modules from the stage, the page's origin,
 * so the browser holds one copy of each and the stage's HMR reaches them.
 */
import { type ChildProcess, fork } from "node:child_process";
import { type IncomingMessage, request, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";

/** The environment variable that says this run of the host is the project's own server ({@link answerApp}). */
export const APP_CHILD = "CAWCO_STAGE_APP";

/** What the child says once it listens. */
interface Listening {
  port: number;
}

/** The child while it stands, and its port once it listens. */
let child: { port: Promise<number>; process: ChildProcess } | undefined;

/** The child's port, starting it when none stands. */
function appPort(): Promise<number> {
  if (child) {
    return child.port;
  }
  const process = fork(fileURLToPath(import.meta.url), [], {
    env: { ...globalThis.process.env, [APP_CHILD]: "1" },
    execPath: globalThis.process.execPath,
    stdio: ["ignore", 2, 2, "ipc"],
  });
  const port = new Promise<number>((done, failed) => {
    process.once("message", (said) => done((said as Listening).port));
    process.once("exit", (code, signal) =>
      failed(
        new Error(
          `The project's own server ended (${signal ?? `exit code ${code}`}) before it listened.`
        )
      )
    );
  });
  const started = { port, process };
  process.once("exit", () => {
    if (child === started) {
      child = undefined;
    }
  });
  child = started;
  return port;
}

/** The child ended: the stage's own server closed or started again from a new config. */
export function appEnded(): void {
  child?.process.kill();
  child = undefined;
}

/** A request the stage's Vite left for the project's own middleware, answered by the child. */
export function relayToApp(
  req: IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void
): void {
  appPort().then((port) => {
    const upstream = request(
      {
        host: "127.0.0.1",
        port,
        method: req.method,
        path: req.url,
        headers: req.headers,
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      }
    );
    upstream.once("error", next);
    req.pipe(upstream);
  }, next);
}

/**
 * The child: `listen` starts the project's own server on a port of its own
 * and answers it; the stage gone (its IPC channel closed), it ends too.
 */
export function answerApp(listen: () => Promise<number>): void {
  process.once("disconnect", () => process.exit(0));
  listen().then(
    (port) => process.send?.({ port } satisfies Listening),
    (error: unknown) => {
      process.stderr.write(
        `The project's own server did not start: ${error instanceof Error ? error.message : String(error)}\n`
      );
      process.exit(1);
    }
  );
}
