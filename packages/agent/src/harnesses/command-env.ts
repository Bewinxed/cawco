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
 * Who a session's commands act as, whatever its harness: `cawco tool` and git
 * there act as this session and no other, on the credential its CawCo MCP
 * sends (session-credential.ts).
 */
export const identityEnv = (
  ctx: Pick<
    HarnessContext,
    "credentialEnv" | "instanceId" | "sessionCredential"
  >
): Record<string, string> => ({
  [CAWCO_ENV.instanceId]: ctx.instanceId,
  ...(ctx.sessionCredential
    ? ctx.credentialEnv?.(ctx.sessionCredential)
    : undefined),
});

/**
 * git reaching the hub's remote as this session (git-credential.ts), its
 * container runtimes through its own doors (session-containers.ts; none in a
 * workspace, whose boundary reaches no runtime), a host-scope delegate's
 * scratch dir as their `TMPDIR` (host-scratch.ts), and the session's own
 * identity ({@link identityEnv}). A workspace's commands run in its
 * boundary, whose executor gives them its scratch dir as `TMPDIR` and keeps
 * the caller's identity.
 */
export const commandEnv = (ctx: HarnessContext): Record<string, string> => ({
  ...sessionGitEnv(),
  ...ctx.containerEnv,
  ...(ctx.hostTmp ? { TMPDIR: ctx.hostTmp } : {}),
  ...identityEnv(ctx),
});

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

/** The environment process `pid` was started with; empty when it can't be read. */
export const startedEnvironment = async (
  pid: number
): Promise<Record<string, string>> =>
  Object.fromEntries(
    ((await processArgs(pid))?.env ?? []).flatMap((variable) => {
      const at = variable.indexOf("=");
      return at > 0 ? [[variable.slice(0, at), variable.slice(at + 1)]] : [];
    })
  );

/** What process `pid` was started with, by variable. */
export const startedWith = async (
  pid: number
): Promise<(name: string) => string | undefined> => {
  const env = await startedEnvironment(pid);
  return (name) => env[name];
};
