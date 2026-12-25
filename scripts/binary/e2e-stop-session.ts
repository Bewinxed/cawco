/**
 * Asks a hub to stop a session the way the dashboard does: a `stop` frame on
 * its dashboard socket. Run inside a container by the installed binary acting
 * as bun (BUN_BE_BUN=1), so the container needs no runtime of its own.
 *   cawco e2e-stop-session.ts <hub http url> <machineId> <instanceId>
 * Exits 1 and prints the hub's words when it refuses the stop (own-refusal.ts).
 */
import { refusalOf } from "./own-refusal";

const [, , hub, machineId, instanceId] = Bun.argv;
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
await Bun.sleep(1500);
socket.close();
if (refused !== undefined) {
  console.error(`the hub refused the stop: ${refused}`);
  process.exit(1);
}
console.log(`asked ${hub} to stop ${instanceId} on ${machineId}`);
