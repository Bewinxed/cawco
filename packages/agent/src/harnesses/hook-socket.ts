/**
 * The socket one session's hook asks its answers on, for a harness that runs
 * CawCo's hook itself (Antigravity's agy-hook.ts, Codex's codex-hook.ts):
 * each run of the hook is one connection, which writes the event as the
 * harness handed it on one line and reads the answer up to its end mark
 * (boundary/protocol.ts `JUDGE_ANSWER_END`).
 */

import { rmSync, statSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { Effect, Schema } from "effect";
import { packedSocketAddress, perl } from "../boundary/hook-judge";
import { JUDGE_ANSWER_END } from "../boundary/protocol";
import { fromPromise } from "../rejected";

/** The socket could not be packed for the hook, or served. */
export class HookSocketError extends Schema.TaggedError<HookSocketError>()(
  "HookSocketError",
  { socket: Schema.String, why: Schema.String }
) {}

/** `socket`'s address as the hook connects with it (boundary/hook-judge.ts `packedSocketAddress`). */
export const hookSocketAddress = Effect.fn("hookSocketAddress")(function* (
  socket: string
) {
  const packed = yield* fromPromise(() => packedSocketAddress(socket));
  if (!packed.ok) {
    return yield* new HookSocketError({
      socket,
      why: `${perl()} could not pack its address (${packed.why})`,
    });
  }
  return packed.address;
});

/** The file at `path` by its device and inode; none when there is none. */
const fileAt = (path: string): string | undefined => {
  const found = statSync(path, { throwIfNoEntry: false });
  return found && `${found.dev}:${found.ino}`;
};

/**
 * Answers a session's hook on `socket` for as long as the scope is open:
 * each connection's line is handed to `answered`, and what it says goes back.
 * One whose answer fails is closed with none, which the hook reads as it
 * reads no answer. A socket an earlier process left is replaced, and the
 * file is removed as the scope closes while it is still this server's: an
 * agent taking the session over may have put its own there.
 */
export const serveHookSocket = Effect.fn("serveHookSocket")(function* (
  socket: string,
  harness: string,
  answered: (line: string) => Promise<string>
) {
  yield* Effect.acquireRelease(
    Effect.callback<
      { file: string | undefined; server: Server },
      HookSocketError
    >((resume) => {
      rmSync(socket, { force: true });
      const server = createServer((connection) => {
        const chunks: Buffer[] = [];
        connection.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          const read = Buffer.concat(chunks);
          const end = read.indexOf(10);
          if (end < 0) {
            return;
          }
          connection.removeAllListeners("data");
          answered(read.subarray(0, end).toString("utf8")).then(
            (text) => connection.end(`${text}${JUDGE_ANSWER_END}`),
            (error: unknown) => {
              console.warn(`[${harness}] a hook event was not read:`, error);
              connection.destroy();
            }
          );
        });
        // A hook its harness killed mid-call leaves nothing to answer.
        connection.on("error", () => connection.destroy());
      });
      server.once("error", (error) =>
        resume(Effect.fail(new HookSocketError({ socket, why: error.message })))
      );
      server.listen(socket, () =>
        resume(Effect.succeed({ server, file: fileAt(socket) }))
      );
    }),
    ({ file, server }) =>
      Effect.sync(() => {
        // Closing unlinks the path it listened on, whosever file is there
        // now, so another's is left by not asking.
        if (fileAt(socket) === file) {
          server.close();
          rmSync(socket, { force: true });
        } else {
          server.unref();
        }
      })
  );
});
