import { BUN_SCRIPT_ENV, bunScriptRuntime } from "./bun-runtime";
import { SERVER_HOST } from "./server-dial";

/**
 * The relay, a bun program: it listens on the unix socket its second argument
 * names in the folder its first names, bound by that bare name from inside
 * the folder so the folder's own length takes nothing of the 107 bytes a
 * socket's path holds, and carries each connection to the server on the port
 * its third names ({@link SERVER_HOST}: on either loopback address), both ways,
 * holding what a side can't take yet until it drains.
 * Every connection is its event loop's, so a canvas's burst of module
 * requests opens no process: socat with `fork` took one per connection (a
 * relay trace on build-box: 300 GETs through the agent spawned 78 to 299).
 */
const RELAY = `
const [dir, socket, port] = process.argv.slice(-3);
process.chdir(dir);
const send = (to, chunk) => {
  const held = to.data.held;
  if (held.length > 0) { held.push(Buffer.from(chunk)); return; }
  const wrote = to.write(chunk);
  if (wrote < chunk.byteLength) held.push(Buffer.from(chunk.subarray(wrote)));
};
const drain = (to) => {
  const held = to.data.held;
  while (held.length > 0) {
    const chunk = held[0];
    const wrote = to.write(chunk);
    if (wrote < chunk.byteLength) { held[0] = chunk.subarray(wrote); return; }
    held.shift();
  }
  if (to.data.ending) to.end();
};
const finish = (to) => {
  if (!to) return;
  if (to.data.held.length > 0) to.data.ending = true; else to.end();
};
Bun.listen({
  unix: socket,
  socket: {
    open(client) {
      client.data = { held: [], early: [], upstream: null, ending: false };
      Bun.connect({
        hostname: ${JSON.stringify(SERVER_HOST)},
        port: Number(port),
        socket: {
          open(upstream) {
            upstream.data = { held: [], client, ending: false };
            client.data.upstream = upstream;
            for (const chunk of client.data.early) send(upstream, chunk);
            client.data.early = [];
          },
          data(upstream, chunk) { send(upstream.data.client, chunk); },
          drain,
          end(upstream) { finish(upstream.data.client); },
          close(upstream) { finish(upstream.data.client); },
          error(upstream) { finish(upstream.data.client); },
          connectError() { client.end(); },
        },
      }).catch(() => client.end());
    },
    data(client, chunk) {
      const { upstream } = client.data;
      if (upstream) send(upstream, chunk); else client.data.early.push(Buffer.from(chunk));
    },
    drain,
    end(client) { finish(client.data.upstream); },
    close(client) { finish(client.data.upstream); },
    error(client) { finish(client.data.upstream); },
  },
});
`;

/** The relay's own command on `name` in `dir` to `port`, and its environment: CawCo's bun (a binary install's runs as bun with `BUN_BE_BUN=1`). */
export const bridgeRelay = (
  dir: string,
  name: string,
  port: number
): { command: string[]; env: Record<string, string> } => ({
  command: [bunScriptRuntime(), "-e", RELAY, dir, name, String(port)],
  env: { ...BUN_SCRIPT_ENV },
});
