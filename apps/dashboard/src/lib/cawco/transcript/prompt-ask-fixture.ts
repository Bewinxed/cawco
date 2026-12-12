/**
 * Caw's Bash ask as the hub presents it (core presentPermission), for the
 * states files of the ask in the composer's grown shape: the hub live
 * (Prompt.stories.ts) and the hub away (PromptReconnecting.stories.ts).
 */
import { presentPermission } from "@cawco/core/permission-presentation";

const input = {
  command: "bun run --cwd apps/dashboard build",
  description: "Build the dashboard to check the new panel compiles",
};

/** Where Caw asks from, as the hub presents it. */
export const ASKED_FROM = {
  asker: "Caw",
  project: "cockpit",
  current: () => undefined,
  memory: () => undefined,
  projectName: () => undefined,
};

/** The ask as the client holds it parked (its PendingPermission). */
const BASH_ASK = {
  heard: 0,
  input,
  instanceId: "probe-instance",
  presentation: presentPermission("Bash", input, ASKED_FROM),
  requestId: "probe-request",
  toolName: "Bash",
};

/** What every story of the ask starts from: Caw's ask up, its parts shown. */
export const ASK_ARGS = {
  request: BASH_ASK,
  asker: "Caw",
  shown: true,
  onanswer: () => null,
};
