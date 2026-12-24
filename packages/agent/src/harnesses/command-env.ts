/**
 * What the commands a harness runs itself get of their session, beyond its
 * account's environment, for a harness whose own process starts them (Codex's
 * app-server, Antigravity's agy).
 */
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { mcpGatewayPort } from "@cawco/core/ports";
import { processArgs } from "@cawco/core/process-identity";
import { sessionGitEnv } from "../git-credential";
import type { HarnessContext } from "../harness";

/**
 * git reaching the hub's remote as this session (git-credential.ts), its
 * container runtimes through its own doors (session-containers.ts; none in a
 * workspace, whose boundary reaches no runtime), a host-scope delegate's
 * scratch dir as their `TMPDIR` (host-scratch.ts), and the session's own
 * identity, as a Claude session's shell has it (claude.ts `sessionEnv`):
 * `cawco tool` there acts as this session and sends the credential its CawCo
 * MCP sends. A workspace's commands run in its boundary, whose executor
 * gives them its scratch dir as `TMPDIR` and keeps the caller's identity.
 */
export const commandEnv = (ctx: HarnessContext): Record<string, string> => ({
  ...sessionGitEnv(),
  ...ctx.containerEnv,
  ...(ctx.hostTmp ? { TMPDIR: ctx.hostTmp } : {}),
  [CAWCO_ENV.instanceId]: ctx.instanceId,
  ...(ctx.sessionCredential
    ? { [CAWCO_ENV.sessionCredential]: ctx.sessionCredential }
    : {}),
});

/**
 * The session credential process `pid` was started with by
 * {@link commandEnv} for session `instanceId`, read from the process's own
 * environment, which the kernel shows its own user alone: where an agent
 * that takes the process back finds it, so it is kept nowhere else. None
 * for a process started for any other session.
 */
export const startedCredential = async (
  pid: number,
  instanceId: string
): Promise<string | undefined> => {
  const held = await startedWith(pid);
  return held(CAWCO_ENV.instanceId) === instanceId
    ? held(CAWCO_ENV.sessionCredential)
    : undefined;
};

/**
 * The MCP gateway port process `pid` was started to reach CawCo's tools on
 * (`CAWCO_MCP_PORT`, which its launch put in its environment), when it is not
 * the one this agent serves on: it reaches none of them until it is started
 * again (core harness.ts `GATEWAY_RELAUNCH`). None for one that names no port:
 * a Codex started by a build before its launch named it.
 */
export const movedGateway = async (
  pid: number
): Promise<string | undefined> => {
  const port = (await startedWith(pid))(CAWCO_ENV.mcpPort);
  return port === String(mcpGatewayPort()) ? undefined : port;
};

/** What process `pid` was started with, by variable. */
export const startedWith = async (
  pid: number
): Promise<(name: string) => string | undefined> => {
  const env = (await processArgs(pid))?.env ?? [];
  return (name) =>
    env
      .find((variable) => variable.startsWith(`${name}=`))
      ?.slice(name.length + 1);
};
