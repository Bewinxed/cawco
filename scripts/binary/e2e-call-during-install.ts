/**
 * Makes CawCo tool calls as a running session, over its MCP connection to this machine's gateway, all the
 * while the machine installs an update: from before its phase says `installing`, through the agent's
 * restart, until it has said something else three times in a row (or 900 s). Each call goes as Claude Code
 * makes it (the MCP SDK's Streamable HTTP client, which resumes a primed stream with `Last-Event-ID`,
 * agent mcp-resume.ts), one at a time, each answer awaited, a `todo_write` (one a restart holds) and a
 * `list_sessions` (one it lets through) in turn. Run inside a container by the installed binary acting as
 * bun (BUN_BE_BUN=1).
 *
 *   cawco e2e-call-during-install.ts <hub url> <machineId> <gateway url> <session pid>
 *
 * Its first call is the install itself: `update_machines` for the machine, made as the session, the call whose
 * own effect restarts the agent relaying it and the hub answering it (hub-tools.ts `startInstalls`). Its line is
 * `trigger ok` or `trigger failed: <what came back>`.
 *
 * The session acts with its own id and credential, read from its held process's environment, as its
 * harness does. Output, one line each: `call <n> <tool> before=<phase> after=<phase> ok` or `... failed:
 * <what came back>`, then `done calls=<n> failed=<n> duringInstall=<n>`.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readWithin } from "../../packages/core/src/bounded";
import { hubClient, refusalText, unwrap } from "../../packages/hub/src/client";

const [, , hub, machineId, gateway, pid] = Bun.argv;
const DEADLINE = Date.now() + 900_000;
/** A call's own bound: past the agent's restart hold (core RESTART_HOLD_MS, five minutes) with room. */
const CALL_MS = 360_000;

const environ = (await Bun.file(`/proc/${pid}/environ`).text())
  .split("\0")
  .map((pair) => pair.split("="))
  .reduce<Record<string, string>>((env, [name, ...value]) => {
    if (name) {
      env[name] = value.join("=");
    }
    return env;
  }, {});
const instanceId = environ.CAWCO_INSTANCE_ID;
// None in a session on THE OLD WAY (agent session-credential.ts).
const credentialFile = environ.CAWCO_SESSION_CREDENTIAL_FILE;
const credential = credentialFile
  ? (await Bun.file(credentialFile).text()).trim()
  : environ.CAWCO_SESSION_CREDENTIAL;
if (!(instanceId && credential)) {
  console.log(
    `done calls=0 failed=1 duringInstall=0: process ${pid} holds no session id or credential`
  );
  process.exit(1);
}

/** The machine's update phase as the hub says it; what it said instead when it did not. */
async function phase(): Promise<string> {
  const read = await readWithin(1000, async (signal) =>
    unwrap(
      await hubClient(hub, (url, init) => fetch(url, { ...init, signal })).api[
        "binary-updates"
      ].machines.get(),
      (refusal) => new Error(refusalText(refusal))
    )
  ).catch((error: unknown) => ({ kind: "failed" as const, error }));
  if (read.kind === "answered") {
    return read.value.machines[machineId]?.phase ?? "no-phase";
  }
  return "unanswered";
}

const client = new Client({ name: "e2e-call-during-install", version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(
    new URL(
      `${gateway}/mcp/cawco?instanceId=${encodeURIComponent(instanceId)}`
    ),
    { requestInit: { headers: { Authorization: `Bearer ${credential}` } } }
  )
);

const CALLS = [
  {
    name: "todo_write",
    arguments: {
      steps: [
        {
          add: "Call through the update",
          within: "60m",
          status: "in_progress",
        },
      ],
    },
  },
  { name: "list_sessions", arguments: {} },
] as const;

// The install, asked by the session itself.
try {
  const started = await client.callTool(
    { name: "update_machines", arguments: { machine: machineId } },
    undefined,
    { timeout: CALL_MS }
  );
  console.log(
    started.isError
      ? `trigger failed: ${JSON.stringify(started.content)}`
      : `trigger ok: ${JSON.stringify(started.content)}`
  );
} catch (error) {
  console.log(
    `trigger failed: ${error instanceof Error ? error.message : String(error)}`
  );
}

let calls = 0;
let failed = 0;
let duringInstall = 0;
let installed = 0;
let seen = false;
while (Date.now() < DEADLINE) {
  const before = await phase();
  seen ||= before === "installing";
  const call = CALLS[calls % CALLS.length] ?? CALLS[0];
  calls += 1;
  let said: string;
  try {
    const result = await client.callTool(
      { name: call.name, arguments: call.arguments },
      undefined,
      { timeout: CALL_MS }
    );
    const text = JSON.stringify(result.content);
    said = result.isError ? `failed: ${text}` : "ok";
  } catch (error) {
    said = `failed: ${error instanceof Error ? error.message : String(error)}`;
  }
  const after = await phase();
  if (said !== "ok") {
    failed += 1;
  }
  if (
    before === "installing" ||
    after === "installing" ||
    before === "unanswered"
  ) {
    duringInstall += 1;
  }
  console.log(
    `call ${calls} ${call.name} before=${before} after=${after} ${said}`
  );
  // Past the install: three reads in a row that say neither installing nor nothing.
  installed =
    seen && !["installing", "unanswered"].includes(after) ? installed + 1 : 0;
  if (installed >= 3) {
    break;
  }
  await Bun.sleep(200);
}
console.log(
  `done calls=${calls} failed=${failed} duringInstall=${duringInstall}`
);
await client.close();
process.exit(0);
