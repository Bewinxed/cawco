/**
 * Codex, described (core harness/descriptor.ts). Its adapter is agent
 * harnesses/codex.ts. Every value here rests on the Codex 0.169.0 audit of
 * 2026-11-17 (the project's `assets/f1ed8995/codex-harness-parity.md`), whose
 * probe each comment names (C-…).
 */
import { IMAGE_MEDIA_TYPES } from "../attachments";
import { MINUTE_MS } from "../time";
import { CODEX_WORDS } from "../words/harness-plugins";
import type { HarnessDescriptor } from "./descriptor";
import { SHARED_MODES } from "./modes";

/**
 * How long OpenAI keeps a prompt cached: "30 minutes" is the default minimum
 * lifetime from GPT-5.6 on, and GPT-5.5 keeps an entry "typically around 30
 * minutes" (developers.openai.com/api/docs/guides/prompt-caching, Cache
 * lifetime).
 */
export const OPENAI_CACHE_MS = 30 * MINUTE_MS;

const DIR = { kind: "dir" } as const;

/**
 * Its tools by the names its hooks and CawCo's asks read them under: its
 * `exec_command` is `Bash` to a hook, `apply_patch` keeps its name, and a
 * namespaced tool is its namespace and name run together (C-a, C-deny).
 */
const SHELL = ["Bash"] as const;
const EDIT = ["apply_patch"] as const;
/** Its hosted web search, which no hook sees and only a config switch turns off (C-tools). */
const SEARCH = ["web_search"] as const;
/** Its subagent tools, `collaboration.*` (C-j, C-tools). */
const SUBAGENTS = [
  "collaborationspawn_agent",
  "collaborationsend_message",
  "collaborationfollowup_task",
  "collaborationwait_agent",
  "collaborationinterrupt_agent",
  "collaborationlist_agents",
] as const;
/**
 * Its own lists: the thread's goal, kept and continued by Codex itself, as
 * the tools code mode offers (C-0), which `features.goals = false` takes away
 * (C-tools); and its `update_plan`, a checklist it offers only where its
 * config turns it on (`tools.update_plan`, off by default in 0.180.0).
 */
const LISTS = [
  "create_goal",
  "get_goal",
  "update_goal",
  "update_plan",
] as const;
/** Its question tool, answered only in its plan collaboration mode, which CawCo never starts (C-h). */
const QUESTIONS = [
  "functionsrequest_user_input",
  "functionsrequest_user_input_async",
] as const;

export const CODEX = {
  kind: "codex",
  tool: "codex",
  words: CODEX_WORDS,

  // An account is a Codex home CawCo keeps under the account's own dir
  // (agent harnesses/codex-home.ts), signed in by Codex itself; its
  // conversations sit in one thread store every home on the machine shares,
  // so a session that changes account carries nothing.
  accountDir: false,
  accountStore: false,
  loadsPlugins: false,
  mcpPerFolder: false,
  mcpAlwaysLoadKey: null,
  // No machine sign-in moves in: CawCo never reads a Codex token, the
  // machine's `~/.codex` included (the owner's pick "Codex's own sign-in",
  // 2026-11-17).
  homeLogin: "none",
  soleProvider: null,
  // Its models are named `<provider>/<id>` by pi-ai's ids: a ChatGPT plan's
  // `openai-codex/…`, an OpenAI key's `openai/…`.
  ownProviderIds: false,
  providerLimit: "account",
  // Tokens priced at API rates, which a ChatGPT plan's work does not cost.
  costMeaning: "estimated",
  usage: {
    scanned: false,
    lacks:
      "CawCo does not scan Codex's usage files: its sessions report their tokens live, and its accounts' limits are read from the provider.",
  },
  compactByOnMovedLine: "named",

  modelCatalog: "machine",
  resolvesModelNames: false,
  // A model it is not offered fails its turn (`modelNotFound`).
  unlistedModels: "none",
  // Its turns report the model's window (`thread/tokenUsage/updated`
  // `modelContextWindow`, C-init), which the machine's catalog carries
  // from then on (agent harnesses/codex.ts `modelCatalog`).
  contextWindow: "catalog",
  // A picture goes to the model as an `input_image` data URL (C-g).
  pictureTypes: IMAGE_MEDIA_TYPES,

  // A thread started with no project AGENTS.md, no skills and a home with
  // no AGENTS.md of CawCo's reads none of them (C-o).
  cleanStartRefused: null,
  permissionModes: SHARED_MODES,
  requiredOnEveryMachine: false,
  startsWithoutConversation: false,
  // Codex writes a thread's file with its first message (0.169.0).
  keepsUnwritten: false,
  // It keeps a large output's head and tail and saves no file (C-s).
  spills: false,
  storeOAuthProviders: {},

  tools: {
    shell: SHELL,
    powershell: [],
    edit: EDIT,
    fetch: [],
    search: SEARCH,
  },
  // Its lists are its goal and its plan; its plan mode is a collaboration mode CawCo
  // never starts, so nothing stands for it.
  nativeTools: {
    subagents: SUBAGENTS,
    todos: LISTS,
    questions: QUESTIONS,
    schedules: [],
  },
  boardOnlyDenied: [...SUBAGENTS, ...SHELL, ...EDIT],
  trimmerDenied: [...SUBAGENTS, ...SHELL, ...EDIT, ...SEARCH],
  // Its hook names, by Claude Code's names in order. An MCP tool is
  // `mcp__<server>__<tool>` (C-d). Its adapter switches off what Codex has a
  // switch for (agent harnesses/codex-session.ts `codexDenials`), and
  // CawCo's hook refuses the rest as it is called (codex-hook.ts).
  cawcoTools: "mcp",
  deniedTools: {
    by: "equivalents",
    equivalents: {
      Agent: SUBAGENTS,
      AskUserQuestion: QUESTIONS,
      Bash: SHELL,
      Edit: EDIT,
      EnterPlanMode: [],
      EnterWorktree: [],
      ExitPlanMode: [],
      ExitWorktree: [],
      Glob: [],
      Grep: [],
      LS: [],
      Monitor: [],
      MultiEdit: EDIT,
      NotebookEdit: [],
      PowerShell: [],
      Read: [],
      Task: SUBAGENTS,
      TaskCreate: LISTS,
      TaskGet: LISTS,
      TaskList: LISTS,
      TaskUpdate: LISTS,
      TodoWrite: LISTS,
      WebFetch: [],
      WebSearch: SEARCH,
      Workflow: [],
      Write: EDIT,
    },
    mcpPrefix: "mcp__",
    mcpSeparator: "__",
    mcpUnsafe: "[^A-Za-z0-9_-]",
  },
  // CawCo runs them, from its one hook on Codex's own hook events, in the
  // thread's config (agent harnesses/codex-hook.ts): a workspace's run inside
  // its boundary, which a hook Codex ran itself, on the host, would not.
  // 0.180.0 raises no event for a call that failed; a command that exits
  // other than 0 is a call that ran. Its tools by its hook's names
  // (codex-rs core `HookToolName`), `apply_patch` with its patch as
  // `command`.
  hooks: {
    runs: "cawco",
    events: [
      "PreToolUse",
      "PostToolUse",
      "SessionStart",
      "UserPromptSubmit",
      "Stop",
    ],
    toolNames: {
      Bash: { name: "Bash" },
      apply_patch: { name: "Edit" },
      spawn_agent: { name: "Agent" },
      view_image: { name: "Read", input: { path: "file_path" } },
    },
  },

  // `.codex/` (config.toml, whose MCP servers ran on the host: C-k; hooks,
  // rules, agents), and its repo plugin marketplace and skills in
  // `.agents/plugins` and `.agents/skills`, held as the whole `.agents` dir,
  // empty and read-only, as OpenCode's, pi's and Antigravity's
  // (clone-denies.ts stands it in once). The adapter also marks every clone
  // untrusted before its first thread (C-k3).
  cloneConfig: {
    ".codex": DIR,
    ".agents": { kind: "dir", readOnly: true },
  },
  // `AGENTS.override.md`, then `AGENTS.md`, in each folder from the
  // repository's root down to its own (developers.openai.com/codex/guides/agents-md).
  instructions: { files: ["AGENTS.override.md", "AGENTS.md"], folders: [] },
  // The machine's own Codex sign-in. CawCo's homes sit under its data dir,
  // which no workspace reads.
  credentialPlaces: [{ in: "home", path: ".codex" }],

  custody: "keeper",
  procIdPrefix: "codex:",
  // A machine's listing is its thread store's, filtered by folder.
  listsAllConversations: false,
  readsStoredContext: false,
  readsThroughCli: true,
  sessionControls: [
    "installSessionCredential",
    "verifySessionCredential",
    "interrupt",
    "setModel",
    "setEffort",
    "setPermissionMode",
    "supportedModels",
    "supportedCommands",
    "reloadSkills",
    "mcpServerStatus",
    "getContextUsage",
    "fleetMcpChanged",
    "fleetMcpHeal",
  ],

  rewindAnchor: "user-turn",
  queuesSends: false,
  commandAsideFor: null,
  // `thread/inject_items`.
  quietNotes: "stored",
  promptCacheMaxMs: OPENAI_CACHE_MS,
  reportsCacheUse: false,
  reportsLimitMoves: false,
  boundaryBeforeCompactionFailure: false,
  subagentEndsWithCall: false,
  callNaming: {
    server: "mcp-prefix",
    skillCall: "read-skill-file",
    turnSkill: "command-name",
  },
} as const satisfies HarnessDescriptor<"codex">;
