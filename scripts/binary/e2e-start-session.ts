/**
 * Asks a hub to start a session the way the dashboard does: a `spawn` frame on
 * its dashboard socket, under a request id of its own, answered by the row the
 * hub opens for it or by a refusal under that id (own-refusal.ts). Run inside
 * a container by the installed binary acting as bun (BUN_BE_BUN=1), so the
 * container needs no runtime of its own.
 *   cawco e2e-start-session.ts <hub http url> <machineId> <instanceId> [<permission mode> <message>]
 * The mode is what the real Claude adapter's sessions are started in, and the
 * stand-in's name none. The message is sent once the session's row is open, as
 * a person's first words are; the hub hands it on as the session starts.
 * Exits 1 and prints the hub's words when it refuses the start, and when it
 * answers it neither way within {@link QUIET_MS}.
 */
import { QUIET_MS } from "../../packages/core/src/bounded";
import { hubClient, refusalText, unwrap } from "../../packages/hub/src/client";
import { refusalOf } from "./own-refusal";

const [, , hub = "", machineId = "", instanceId = "", permissionMode, text] =
  Bun.argv;
const requestId = crypto.randomUUID();
const socket = new WebSocket(`${hub.replace("http", "ws")}/ws/dashboard`);
let refused: string | undefined;
socket.onmessage = (event) => {
  refused ??= refusalOf(String(event.data), requestId);
};
await new Promise<void>((resolve, reject) => {
  socket.onopen = () => resolve();
  socket.onerror = () =>
    reject(new Error("the hub's dashboard socket did not open"));
});
socket.send(
  JSON.stringify({
    verb: "spawn",
    machineId,
    instanceId,
    requestId,
    payload: {
      instanceId,
      cwd: "/tmp",
      harness: "claude",
      model: "claude-sonnet-5",
      ...(permissionMode ? { permissionMode } : {}),
    },
  })
);

/** Whether the hub has opened the session's row; one that is restarting has not said. */
const opened = async (): Promise<boolean> => {
  try {
    const rows = unwrap(
      await hubClient(hub, fetch).api.instances.get(),
      (refusal) => new Error(refusalText(refusal))
    );
    return rows.some((row) => row.id === instanceId);
  } catch {
    return false;
  }
};

const giveUp = Date.now() + QUIET_MS;
let taken = false;
while (!taken && refused === undefined && Date.now() < giveUp) {
  taken = await opened();
  // After the row too: a start refused as its row opened says so beside it.
  await Bun.sleep(100);
}
if (text && taken && refused === undefined) {
  const uuid = crypto.randomUUID();
  socket.send(
    JSON.stringify({
      type: "command",
      commandId: uuid,
      kind: "send",
      machineId,
      sessionId: instanceId,
      payload: {
        instanceId,
        message: {
          type: "user",
          uuid,
          message: { role: "user", content: text },
          parent_tool_use_id: null,
          origin: { kind: "human" },
        },
      },
    })
  );
}
// Closed once what was sent has left it.
socket.close();
if (refused !== undefined || !taken) {
  console.error(
    refused === undefined
      ? `the hub neither took nor refused the start of ${instanceId} within ${QUIET_MS / 1000}s`
      : `the hub refused the start: ${refused}`
  );
  process.exit(1);
}
console.log(`asked ${hub} to start ${instanceId} on ${machineId}`);
