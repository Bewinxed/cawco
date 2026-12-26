/**
 * CawCo's environment variables, by name ({@link CAWCO_ENV}): a file of its
 * own that imports nothing, so a process that must load nothing else of core
 * (the srt host a workspace's boundary runs, agent boundary-host.ts, through
 * session-env.ts) reads the same registry.
 */

/**
 * Every environment variable cawco reads, by the name it is spelled on a
 * machine. This is the inventory: a variable that is not in here is one nobody
 * will find next time, so add it here first and read it through
 * {@link readEnv}.
 *
 * Four call sites read a name below as a bare literal, and are meant to. Each
 * runs somewhere this module cannot be imported, not somewhere the registry
 * does not apply — being listed here is what keeps them findable:
 * `packages/hub/drizzle.config.ts` (drizzle-kit bundles it with its own loader
 * and never resolves workspace TypeScript), `apps/dashboard/serve.ts` and
 * `vite.config.ts` (outside the app bundle), and the opencode handoff plugin
 * source in `packages/agent/src/harnesses/opencode.ts` (a string executed in
 * the opencode child process).
 */
export const CAWCO_ENV = {
  hubUrl: "CAWCO_HUB_URL",
  /**
   * The hub the dashboard's `vite dev` server talks to, and the only one: a
   * dev server reads no other variable and has no default, and without it
   * refuses each request that needs the hub. The fleet exports `CAWCO_HUB_URL` into every session's
   * shell and never this, so a leaf's test pages reach the live hub only
   * when the leaf names it here on purpose. The `--dev` service unit does.
   */
  devHubUrl: "CAWCO_DEV_HUB_URL",
  hubPort: "CAWCO_HUB_PORT",
  /**
   * The ports the hub's preview listeners take, `first-last` (default: the
   * hundred after the hub's own port): one per session whose preview or
   * canvas is in use, so each preview is an origin of its own; in host mode
   * the first one routes every preview by its Host.
   */
  previewPorts: "CAWCO_PREVIEW_PORTS",
  machineId: "CAWCO_MACHINE_ID",
  /** To the installer: `0` leaves updates to the person, `1` turns them on where this machine kept a hub with its own setting. */
  autoUpdate: "CAWCO_AUTO_UPDATE",
  /**
   * `1` leaves the tools on the machine as they are: its agent installs and
   * updates none, the hub's own pass and a press alike (agent tools.ts
   * `install`). A scratch machine runs on a person's computer and finds
   * their Claude Code on its PATH, so it starts with it on.
   */
  keepTools: "CAWCO_KEEP_TOOLS",
  /** `1` stops the hub advertising itself over mDNS. */
  noMdns: "CAWCO_NO_MDNS",
  /**
   * `1` turns on the hub's debug log lines: per-frame traces a production
   * log should not carry: routines.ts's run sessions' frames, suggest.ts's
   * and meaning.ts's per-call Jev lines, git-remote.ts's per-object LFS
   * lines. Scratch fleets run their hub with it on.
   */
  debug: "CAWCO_DEBUG",
  /**
   * The repository usability feedback is filed on, `host/owner/repo`
   * (default core usability-feedback.ts `FEEDBACK_REPO`, CawCo's own): a
   * scratch fleet names a repository of its own to try the tool without
   * posting on CawCo's.
   */
  feedbackRepo: "CAWCO_FEEDBACK_REPO",
  /**
   * Overrides the socket `sessiondEndpoint()` derives — the daemon listens on
   * it and every client dials it, so both ends must read the same variable.
   */
  sessiondEndpoint: "CAWCO_SESSIOND_ENDPOINT",
  /**
   * Set by sessiond in each child it starts, a value of that child's own,
   * and inherited by everything the child starts: when the child ends, every
   * process still carrying it is ended with it, wherever it went (sessiond
   * server.ts `readTree`). Read by sessiond, and by the agent as it says
   * what a session's end takes ({@link import("./child-tree").markOf}), from
   * other processes' environments.
   */
  sessiondTree: "CAWCO_SESSIOND_TREE",
  /** Where the links the hub hands out point. */
  dashboardUrl: "CAWCO_DASHBOARD_URL",
  /**
   * The dashboard's port on the hub's machine when it is not
   * {@link localDashboardPort}: a scratch fleet's, which serves its
   * dashboard on a port of its own beside the loopback port its agents
   * carry. The installer writes none (hub config.ts `DASHBOARD_PORT`).
   */
  dashboardPort: "CAWCO_DASHBOARD_PORT",
  /** The dashboard's port, on the hub's machine and every computer's loopback ({@link localDashboardPort}). */
  localDashboardPort: "CAWCO_LOCAL_DASHBOARD_PORT",
  /** The loopback port the hub's relay receiver listens on (default: one the OS picks free). */
  relayPort: "CAWCO_RELAY_PORT",
  /**
   * A project file's budget in characters: what one brief carries of a
   * file its task names, and the most AGENTS.md may hold (hub memory.ts).
   * Default in hub config.ts.
   */
  memoryFileChars: "CAWCO_MEMORY_FILE_CHARS",
  /** Where the hub's SQLite file lives, overriding the default data dir. */
  dbPath: "CAWCO_DB_PATH",
  /**
   * The session a shell belongs to, and the file its credential is read from
   * (agent session-credential.ts): set in every session's shell, so `cawco
   * tool` there acts as that session and no other.
   */
  instanceId: "CAWCO_INSTANCE_ID",
  sessionCredentialFile: "CAWCO_SESSION_CREDENTIAL_FILE",
  /**
   * What stands in the file's place for a session on THE OLD WAY (agent
   * session-credential.ts).
   */
  sessionCredential: "CAWCO_SESSION_CREDENTIAL",
  /**
   * Set by the agent on each stage's host and preview server it starts in a
   * workspace's boundary (agent stage.ts `start`), its value the stage's key,
   * and inherited by everything that server starts: what in a boundary is
   * CawCo's own server and moves with a handover (agent boundary/servers.ts
   * `serversIn`). Read by the agent alone, from other processes'
   * environments.
   */
  stageServer: "CAWCO_STAGE_SERVER",
  /**
   * Inside a workspace's boundary, which reaches none of the owner's
   * machines: the unix socket of the agent's door to the hub's two tool
   * routes, which `cawco tools` and `cawco tool` go through instead of the hub.
   */
  toolSocket: "CAWCO_TOOL_SOCKET",
  /**
   * The workspace whose Linux view an OpenCode server runs in (agent
   * opencode.ts, layer.ts): CawCo's plugin there takes every session of the
   * server as that workspace's, since views of one folder share its path.
   */
  viewWorkspace: "CAWCO_VIEW_WORKSPACE",
  /**
   * Set on an OpenCode server that runs a workspace's sessions on the
   * person's own sign-ins (agent opencode.ts): CawCo's plugin there has the
   * agent bring its copy of a sign-in up to date before each model request.
   */
  personSignIns: "CAWCO_PERSON_SIGN_INS",
  /** Which service manager the installer targets: `systemd`, `launchd`, … */
  serviceMode: "CAWCO_SERVICE_MODE",
  /**
   * The port of the agent's MCP gateway ({@link mcpGatewayPort}). Unset on
   * every installed machine; a second agent on one host (a rig, a dev
   * checkout) names its own.
   */
  mcpPort: "CAWCO_MCP_PORT",
  /**
   * Set by the agent on the process of a session whose harness fixes its MCP
   * servers as it starts: the fleet servers it was started with, each
   * `<name>=<its config's mark>`, which an agent that takes the process back
   * reads (agent started-mcp.ts).
   */
  startedMcp: "CAWCO_STARTED_MCP",
  /**
   * The port of the agent's DevTools gate (browser.ts `browserGatePort`).
   * Unset on every installed machine; a second agent on one host (a rig, a
   * scratch fleet) names its own.
   */
  browserGatePort: "CAWCO_BROWSER_GATE_PORT",
  /**
   * The stream relay journey's stand-ins (hub relay-journey.ts, agent
   * browser/relay.ts), each unset on every installed machine; a scratch
   * fleet names its own so no request leaves the machine: Cloudflare's API
   * origin (`https://api.cloudflare.com/client/v4`), the page listing
   * Cloudflare's IPv4 ranges, the DNS server the name check asks
   * (`host:port`) in place of the system's, the STUN server the agent asks
   * for its router's address.
   */
  cloudflareApi: "CAWCO_CLOUDFLARE_API",
  cloudflareIps: "CAWCO_CLOUDFLARE_IPS",
  relayDns: "CAWCO_RELAY_DNS",
  stunServer: "CAWCO_STUN_SERVER",
  /**
   * One agy session's judge, set on its `agy acp` process and read by the
   * hook agy runs before each tool call, which inherits agy's environment
   * (agent harnesses/agy-hook.ts `AGY_JUDGE_ENV`). The
   * hook reads it in perl, so cawco itself never does.
   */
  agyJudge: "CAWCO_AGY_JUDGE",
  /**
   * One Codex session's agent, set on its `codex app-server` and read by the
   * hook Codex runs on its hook events, which inherits the app-server's
   * environment (agent harnesses/codex-hook.ts `codexHookEnv`). The hook
   * reads it in perl; an agent that takes the app-server back reads whether
   * it has one.
   */
  codexHook: "CAWCO_CODEX_HOOK",
  /**
   * The tools one Codex session was started without, set on its `codex
   * app-server` beside {@link CAWCO_ENV.codexHook}, as JSON (agent
   * harnesses/codex-hook.ts `CodexHeld`): an agent that takes the app-server
   * back holds it to them. Read by the agent alone.
   */
  codexDenied: "CAWCO_CODEX_DENIED",
  /**
   * What one Codex session's hook goes by where the agent it finds is of a
   * build that answers no such hook, set beside {@link CAWCO_ENV.codexHook}
   * and read by the hook alone, in perl (agent harnesses/codex-hook.ts): the
   * socket on which the machine's agent says who it is, packed as the hook's
   * own, and the tools the session is denied, by Codex's names, with commas.
   */
  codexAgent: "CAWCO_CODEX_AGENT",
  codexRefused: "CAWCO_CODEX_REFUSED",
  /**
   * One agy session's command environment, set on its `agy acp` process: the
   * shell lines that turn agy's own environment back into the one every
   * command of the session runs in (agent harnesses/agy-launch.ts
   * `withCommandEnv`), which the judge's rewrite of each command line
   * evaluates first (agent harnesses/agy-judge.ts `COMMAND_ENV`), or, in
   * agy's own default home, where no judge runs, the file `BASH_ENV` names
   * (agy-launch.ts `OWN_COMMAND_ENV`). A shell evaluates it, so cawco itself
   * never reads it.
   */
  agyCommandEnv: "CAWCO_AGY_COMMAND_ENV",
} as const;

/** One of {@link CAWCO_ENV}'s variable names. */
export type CawcoEnvVar = (typeof CAWCO_ENV)[keyof typeof CAWCO_ENV];

/**
 * Reads one of cawco's environment variables. Typed to the registry so a
 * variable cannot escape it as a bare literal again — which is how five of
 * them escaped in the first place.
 *
 * `env` is a parameter so callers that hold a child's environment — the
 * spawner, the installer's rendered unit — can resolve against it too.
 */
export const readEnv = (
  name: CawcoEnvVar,
  env: Record<string, string | undefined> = process.env
): string | undefined => env[name];
