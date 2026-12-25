/**
 * TypeScript 7's synchronous API under Bun. SvelteKit reads a project's
 * routes with it as its Vite plugin starts, so with TypeScript 7 installed
 * no stage started.
 *
 * The API runs the compiler as a child and talks to it with `readSync` and
 * `writeSync` on its pipes' file numbers, which it takes from
 * `child.stdout._handle.fd` (typescript 7.1.2 dist/api/syncChannel.js:150).
 * That is Node's `Pipe`; Bun's child streams have no `_handle`
 * (oven-sh/bun#39747, read on 1.5.0). What Bun does give is the number of a
 * pipe past the first three (`Subprocess.stdio`, the caller's to close), so
 * the child is started over one, which a shell makes its stdin and stdout
 * and then becomes the compiler (`exec`: one process, its pid the child's).
 *
 * Each child is asked first whether it has a `_handle`, so the day Bun
 * gives one this stands aside. Windows takes a named pipe instead, which
 * needs none of it.
 */
import childProcess, { type ChildProcess } from "node:child_process";
import { closeSync } from "node:fs";

/** Its arguments say a spawn is the synchronous API's (typescript dist/api/options.js `getAPIProcessArgs`). */
const isSyncApi = (args: unknown): args is string[] =>
  Array.isArray(args) && args[0] === "--api" && !args.includes("--async");

/** Whether `child`'s streams carry the handle the API reads its pipes' numbers from. */
const hasHandle = ({ stdout }: ChildProcess): boolean =>
  stdout !== null && Reflect.get(stdout, "_handle") !== undefined;

/** `command` started over one pipe whose number is known, with what the API uses of a child: its two ends, `kill`, `unref` and `exitCode`. */
function overOnePipe(command: string, args: string[]) {
  const child = Bun.spawn(
    // biome-ignore lint/plugin/no-system-path: the shell Node's and Bun's own `child_process.exec` run, at this path on every system but Windows.
    ["/bin/sh", "-c", 'exec "$@" <&3 >&3 3>&-', "sh", command, ...args],
    { env: process.env, stdio: ["ignore", "ignore", "inherit", "pipe"] }
  );
  const [, , , fd] = child.stdio;
  if (typeof fd !== "number") {
    child.kill();
    throw new Error("Bun gave no file number for the compiler's pipe.");
  }
  let open = true;
  /** Both of the API's ends are the one pipe, closed once. */
  const end = {
    _handle: { fd },
    destroy: () => {
      if (open) {
        open = false;
        closeSync(fd);
      }
    },
    pause: () => undefined,
    unref: () => undefined,
  };
  return {
    get exitCode() {
      return child.exitCode;
    },
    kill: () => child.kill(),
    pid: child.pid,
    stdin: end,
    stdout: end,
    unref: () => child.unref(),
  };
}

/** Every child this process starts for that API is started so that it can talk to it. */
export function syncPipes(): void {
  if (typeof Bun === "undefined" || process.platform === "win32") {
    return;
  }
  const { spawn } = childProcess;
  childProcess.spawn = new Proxy(spawn, {
    apply: (target, self, given: Parameters<typeof spawn>) => {
      const child: ChildProcess = Reflect.apply(target, self, given);
      const [command, args] = given;
      if (!isSyncApi(args) || hasHandle(child)) {
        return child;
      }
      child.kill();
      return overOnePipe(command, args);
    },
  });
}
