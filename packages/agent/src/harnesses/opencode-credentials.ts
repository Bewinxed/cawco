/**
 * The session credentials of this agent's OpenCode sessions, by OpenCode
 * session id, each with its CawCo instance id: what the cawco plugin stamps
 * into each `cawco_*` call, and each browser call outside a workspace
 * (`__cawco.credential`), and sets in each of the
 * session's shells, because OpenCode has no per-session or per-call MCP
 * header and one server runs every session. Its remote entries carry static
 * `headers` per server, and one server's transports are shared by every
 * session in a directory (opencode.ai/docs/mcp-servers; `requestInit:
 * mcp.headers` in packages/opencode/src/mcp/index.ts). Per-call headers are an
 * open upstream PR (anomalyco/opencode#28319), not a release.
 *
 * The file lives where the agent's private files do (private-files.ts), which
 * every workspace boundary hides (a tmpfs over its parent on Linux, a read
 * deny on macOS): the OpenCode server outside the boundary reads it, no
 * delegate's shell can.
 */
import { delegationHubUrl } from "../delegation";
import { privatePlaces, readPrivate, writePrivate } from "../private-files";

export interface HeldCredential {
  /**
   * What the session's shells name the machine's container runtimes by: its
   * own doors (agent `HarnessContext.containerEnv`), which the plugin sets
   * in each of its shells, as one server runs every session.
   */
  containerEnv: Readonly<Record<string, string>>;
  credential: string;
  /**
   * What the session's shells are told of the credential (agent
   * session-credential.ts `credentialEnv`), which the plugin sets in each.
   * Absent from an entry on THE OLD WAY (session-credential.ts); once that is
   * gone every entry has it.
   */
  credentialEnv?: Readonly<Record<string, string>>;
  instanceId: string;
  /**
   * A host-scope delegate's scratch dir (agent `HarnessContext.hostTmp`),
   * which the plugin sets as `TMPDIR` in each of its shells; null for any
   * other session.
   */
  tmp: string | null;
  /**
   * The workspace whose boundary the session's spawn put it in (agent
   * `HarnessContext.workspace`), or null for none. The plugin reads it for a
   * location a place holds (core workspace-id.ts `place`): one OpenCode location serves
   * every session in its folder, and only the place's own sessions there are
   * bounded by it.
   */
  workspace: string | null;
}

/** One file per hub, so an agent for a test hub never touches the machine's. */
const fileName = (): string =>
  `opencode-${new URL(delegationHubUrl()).host.replaceAll(":", "_")}.json`;

/** Every place the file may be: the newest there is the one to read (private-files.ts `newestOf`). */
export const opencodeCredentialFiles = (): string[] =>
  privatePlaces(fileName());

export const readOpencodeCredentials = (): Record<string, HeldCredential> =>
  JSON.parse(readPrivate(fileName()) ?? "{}");

/** `change` applied to the stored credentials, read and written in one step, whole and owner-only. */
const rewrite = (
  change: (stored: Record<string, HeldCredential>) => void
): void => {
  const stored = readOpencodeCredentials();
  change(stored);
  writePrivate(fileName(), JSON.stringify(stored));
};

/**
 * Records `held` as `sessionId`'s, beside every other session's. A session's
 * entry leaves only when the session is stopped ({@link
 * forgetOpencodeCredential}): it is read back when an agent takes the session
 * over after a restart, and a store that kept only the sessions it knew of
 * dropped the ones starting beside it, which then failed at the next restart
 * ("This OpenCode session holds no session credential", 101 of 120 in the
 * agent-loop probe, 2026-10-24).
 */
export const storeOpencodeCredential = (
  sessionId: string,
  held: HeldCredential
): void =>
  rewrite((stored) => {
    stored[sessionId] = held;
  });

/** The stopped session `sessionId`'s entry, gone: its next start installs a fresh one. */
export const forgetOpencodeCredential = (sessionId: string): void =>
  rewrite((stored) => {
    delete stored[sessionId];
  });
