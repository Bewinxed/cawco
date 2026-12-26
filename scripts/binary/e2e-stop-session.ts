/**
 * Asks a hub to stop a session the way the dashboard does: a `stop` frame on
 * its dashboard socket, and waits until the hub lists it running no more. Run
 * inside a container by the installed binary acting as bun (BUN_BE_BUN=1), so
 * the container needs no runtime of its own.
 *   cawco e2e-stop-session.ts <hub http url> <machineId> <instanceId>
 * Exits 1 and prints the hub's words when it refuses the stop (own-refusal.ts),
 * and when it does neither within {@link QUIET_MS}.
 */
import { QUIET_MS } from "../../packages/core/src/bounded";
import { hubClient, refusalText, unwrap } from "../../packages/hub/src/client";
import { refusalOf } from "./own-refusal";

const [, , hub = "", machineId = "", instanceId = ""] = Bun.argv;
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
    verb: "stop",
    machineId,
    instanceId,
    requestId,
    payload: { instanceId, harness: "claude" },
  })
);
const running = async (): Promise<boolean> =>
  unwrap(
    await hubClient(hub, fetch).api.instances.get(),
    (refusal) => new Error(refusalText(refusal))
  ).some((row) => row.id === instanceId && row.status === "running");
const giveUp = Date.now() + QUIET_MS;
let stopped = false;
while (!stopped && refused === undefined && Date.now() < giveUp) {
  await Bun.sleep(100);
  stopped = !(await running());
}
socket.close();
if (refused !== undefined || !stopped) {
  console.error(
    refused === undefined
      ? `the hub still lists ${instanceId} running ${QUIET_MS / 1000}s after it was asked to stop it`
      : `the hub refused the stop: ${refused}`
  );
  process.exit(1);
}
console.log(`asked ${hub} to stop ${instanceId} on ${machineId}`);
