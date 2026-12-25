import { DESIGNED_WAITS } from "./fleet-watch";
import { DAY_MS } from "./time";

/**
 * The hard wall clock on any CawCo tool call, in every harness: finish_item
 * waits its landing's turn behind others, and creating a delegate's
 * workspace runs minutes. Claude Code takes it as the server's `timeout` (agent
 * delegation.ts), OpenCode as the server's `timeout.execution` (agent
 * harnesses/opencode.ts), pi's tool door as its read deadline. Our call.
 */
export const LONG_CALL_WALL_MS = DAY_MS;

/** Tools that run for minutes, and what the hub's progress heartbeat says meanwhile. */
export const LONG_CALLS: Readonly<Record<string, string>> = {
  // Starts the session's browser first when it sleeps.
  browser_ask: "Finding your page in the browser",
  // Signed in already: the session connects to the server again.
  connect_ask: "Reading what this session holds of the server",
  delegate: "Creating the delegate's workspace",
  generate_image: "Generating the image",
  continue_session: "Summarising the session",
  finish_item: "Landing the work item",
  task_start: "Creating the attempt's workspace",
  start_session: "Waiting for the machine to start the session",
  project_create: "Starting the project's conversation",
};

/** What the heartbeat says in place of {@link LONG_CALLS} while the workspace a call waits for is whole but for its package caches, which a machine that can't share its own copies for each (agent host-stores.ts `cloneStores`). */
export const GETTING_STORES = "Getting the workspace's package caches";

/**
 * Whether a CawCo tool (by its own name, the harness's prefix off) may run
 * past a quick call's deadline: a long call, or a designed wait
 * ({@link DESIGNED_WAITS}). Such a call is bounded by
 * {@link LONG_CALL_WALL_MS} alone. A call that asks the person answers at
 * once (core asks.ts), so none is here.
 */
export const runsLong = (name: string): boolean =>
  Object.hasOwn(LONG_CALLS, name) || DESIGNED_WAITS.has(name);
