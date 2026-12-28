import { createHash } from "node:crypto";
import { type Dirent, existsSync, lstatSync, readdirSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import {
  CLAUDE_DIR_NAME,
  CLAUDE_JSON_NAME,
  FLEET_CLAUDE_DIR,
  FLEET_PLUGINS_DIR,
  PLACED_MEMORY,
  PROJECT_SKILLS,
  TREE_STORE_DIR,
} from "../claude-dirs";
import { agyAccountRecord, piAgentDir } from "./harnesses";
import { cawcoDataDir } from "./roots";

/**
 * Node-only paths shared across packages. Kept out of the main entry, which
 * the dashboard bundles for the browser.
 *
 * This file owns every Claude Code dir on a machine; nothing else builds a
 * path into one (`bun run claude-paths:check`). A Claude session runs in one
 * config dir, `CLAUDE_CONFIG_DIR`: its account's ({@link accountConfigDir}),
 * or {@link claudeHome} for a session on no account. What a config dir holds
 * is in one of three classes, each read from Claude Code's own docs
 * (https://code.claude.com/docs/en/claude-directory) and from real listings
 * of `~/.claude` and account dirs:
 * - the user layer ({@link USER_LAYER_DIRS}, {@link USER_LAYER_FILES}): one
 *   copy in {@link claudeHome}, linked into every account dir;
 * - per session ({@link SESSION_ENTRIES}): in the session's own dir,
 *   {@link sessionConfigDir}, carried whole when its account changes;
 * - per account: everything else (the credential, `.claude.json`, caches,
 *   telemetry, prompt history, process files), never linked or carried.
 */

/** Where every account's stores live on a machine, one dir per account. */
export const accountsRoot = (): string => join(homedir(), ".cawco", "accounts");

/**
 * Claude Code's own config dir on this machine, `~/.claude`: where it runs
 * with no `CLAUDE_CONFIG_DIR`. The user layer's one copy (fleet sync writes
 * there; every account dir links to it), and the dir of a session on no
 * account.
 */
export const claudeHome = (): string => join(homedir(), CLAUDE_DIR_NAME);

/** A path under the user layer on this machine. */
export const userLayerPath = (...parts: string[]): string =>
  join(claudeHome(), ...parts);

/**
 * The `.claude.json` of {@link claudeHome}: beside it, `~/.claude.json`, as
 * Claude Code keeps it for the default dir (every Claude Code on the machine
 * reads it too).
 */
export const claudeHomeJson = (): string => join(homedir(), CLAUDE_JSON_NAME);

/** Claude Code's sign-in in a config dir, where it keeps none in a keychain. */
export const CLAUDE_CREDENTIALS = ".credentials.json";

/**
 * One account's Claude Code config dir on this machine: its own credential,
 * transcripts and `.claude.json`, and the fleet's user layer linked in.
 */
export const accountConfigDir = (accountId: string): string =>
  join(accountsRoot(), accountId, "claude");

/** The `.claude.json` inside an account's dir, where its MCP servers and login identity live. */
export const accountClaudeJson = (accountId: string): string =>
  join(accountConfigDir(accountId), CLAUDE_JSON_NAME);

/**
 * The one dir a Claude session's own data is in: its account's dir, or
 * {@link claudeHome} for a session on no account. Every change of a row's
 * account carries the session's data here before the row says so, so a
 * reader with the row reads this dir and no other.
 */
export const sessionConfigDir = ({
  accountId,
}: {
  accountId?: string | null;
}): string => (accountId ? accountConfigDir(accountId) : claudeHome());

/**
 * Where this machine keeps a second name for every file of a conversation
 * that has to stay (agent claude-kept.ts): laid out as a config dir is
 * ({@link SESSION_ENTRIES}), and no Claude Code ever runs on it, so none of
 * them cleans it up. Beside {@link accountsRoot}, on the disk the accounts'
 * dirs are on, as a hard link needs.
 */
export const keptClaudeDir = (): string =>
  join(dirname(accountsRoot()), "kept", "claude");

/**
 * What was kept in {@link keptClaudeDir} of conversations whose sessions were
 * removed while a build ran that knew nothing of it, where nothing says
 * whether the person deleted the conversation too (agent claude-kept.ts):
 * laid out the same, and read by no listing, search or lookup.
 */
export const unsureClaudeDir = (): string =>
  join(dirname(keptClaudeDir()), "claude-unsure");

/** A project's own Claude Code dir: `<cwd>/.claude`, read whatever config dir a session runs in. */
export const projectClaudeDir = (cwd: string, ...parts: string[]): string =>
  join(cwd, CLAUDE_DIR_NAME, ...parts);

/**
 * Where a project's memory documents are placed in a folder (agent
 * placed-memory.ts): its `.claude/rules/cawco/`. Claude Code loads every
 * rule file under `.claude/rules/` at a session's launch ("All `.md` files
 * are discovered recursively", code.claude.com/docs/en/memory).
 */
export const placedMemoryDir = (cwd: string): string =>
  join(cwd, PLACED_MEMORY);

/** The store of the trees the entries of `dir` link to (claude-dirs.ts {@link TREE_STORE_DIR}). */
export const treeStoreOf = (dir: string): string =>
  join(dirname(dir), TREE_STORE_DIR, basename(dir));

/**
 * The dirs of a config dir that are the user's, not an account's: one copy
 * in {@link claudeHome}, each linked into every account dir. Each is a
 * global-scope entry of https://code.claude.com/docs/en/claude-directory
 * ("files in `~/.claude` are personal configuration that applies across all
 * your projects"), or one earlier versions made for their own writes
 * ({@link USER_LAYER_LEFT_DIRS}). `plans` too: plan mode writes there by
 * default, by a random name a transcript then names by its full path, so
 * one copy keeps that path good on every account. And
 * {@link TREE_STORE_DIR}, where each fleet skill earlier versions wrote
 * into `skills` links to by a relative link
 * (`../.cawco-trees/skills/<tree>`): a workspace's boundary on Linux binds
 * `skills` at the account dir's own name, so the link resolves beside that
 * name, and an account dir without the store there read every fleet skill
 * as missing (`ls $CLAUDE_CONFIG_DIR/skills/interface-craft/`: "No such
 * file or directory", 2026-10-16). A skill the person edited is left as
 * that link.
 */
export const USER_LAYER_DIRS = [
  "memories",
  "rules",
  "skills",
  TREE_STORE_DIR,
  "commands",
  "agents",
  "output-styles",
  "workflows",
  "agent-memory",
  "plugins",
  "themes",
  "plans",
] as const;

/**
 * The dirs of {@link USER_LAYER_DIRS} earlier versions made for their own
 * writes, which CawCo writes into no longer: `memories`, the documents the
 * user layer's CLAUDE.md linked, and {@link TREE_STORE_DIR}, the trees the
 * fleet skills in `skills` linked into. One the person kept something in
 * stays shared with every account; none is made again (agent accounts.ts
 * `linkUserLayer`), and an empty one goes (agent fleet.ts
 * `dropUserLayerFolders`).
 */
export const USER_LAYER_LEFT_DIRS: ReadonlySet<string> = new Set([
  "memories",
  TREE_STORE_DIR,
]);

/**
 * The dir in {@link claudeHome} where earlier versions wrote the fleet's
 * marketplaces, one per fleet marketplace, each registered with Claude Code
 * as a `directory` marketplace and its plugins installed at user scope.
 * Read only by the one cleanup that takes them back out (agent fleet.ts
 * `dropUserLayerWrites`); sessions load the fleet's plugins from
 * {@link fleetPluginsDir} now.
 */
export const VENDOR_MARKETPLACES_DIR = "cawco-marketplaces";

/**
 * The root CawCo hands every Claude Code session it starts as an added
 * directory (`additionalDirectories`, the CLI's `--add-dir`): its
 * `.claude/skills` holds the fleet's skills and its `.claude/agents` the
 * fleet's subagents. "When you add a directory with `--add-dir` or
 * `/add-dir`, Claude Code loads the skills in that directory's
 * `.claude/skills/`, along with its `.claude/commands/` and
 * `.claude/agents/`" (code.claude.com/docs/en/skills). CawCo's own, under
 * its data dir: the person's own `claude` never reads it.
 */
export const fleetClaudeRoot = (): string =>
  join(cawcoDataDir(), FLEET_CLAUDE_DIR);

/** The fleet's skills for Claude Code, which OpenCode loads too (its launch config's `skills`). */
export const claudeSkillsDir = (): string =>
  join(fleetClaudeRoot(), CLAUDE_DIR_NAME, "skills");

/** The fleet's subagents for Claude Code, one `<name>.md` each. */
export const fleetAgentsDir = (): string =>
  join(fleetClaudeRoot(), CLAUDE_DIR_NAME, "agents");

/**
 * Where earlier versions wrote the fleet's skills: the person's own skills
 * dir in the user layer. Read only by the cleanup (agent fleet.ts
 * `dropUserLayerWrites`).
 */
export const userLayerSkillsDir = (): string => userLayerPath("skills");

/**
 * The fleet's plugins, one `<marketplace>/plugins/<plugin>` tree each, as
 * the hub resolved them: each loaded into every Claude Code session as a
 * local plugin (the SDK's `plugins: [{ type: "local", path }]`), installed
 * nowhere.
 */
export const fleetPluginsDir = (): string =>
  join(cawcoDataDir(), FLEET_PLUGINS_DIR);

/** Where a project's fleet skills are placed in a folder: its project skills, which Claude Code and OpenCode both read. */
export const placedSkillsDir = (cwd: string): string =>
  join(cwd, PROJECT_SKILLS);

/** The user layer's files ({@link USER_LAYER_DIRS} has why each is the user's). */
export const USER_LAYER_FILES = [
  "CLAUDE.md",
  "settings.json",
  "keybindings.json",
] as const;

/** The longest slug Claude Code keeps whole (the SDK's `zo`, 0.3.358). */
// @limit measured: read off Claude Code's SDK 0.3.358, its `zo` caps a project slug at 200 characters; no document states it
const SLUG_MAX = 200;

/** The longest slug it writes where a file's name is held shorter ({@link heldShort}; the SDK's `hk`, 0.3.358). */
// @limit external: the longest name an encrypted Linux home (eCryptfs) takes, 143 bytes, which Claude Code's SDK 0.3.358 cuts a slug to there (its `hk`)
const SHORT_SLUG_MAX = 143;

/**
 * Whether the filesystem the config dirs are on refuses a name past {@link
 * SHORT_SLUG_MAX}, as an encrypted Linux home does ("Fixed conversations not
 * being saved on encrypted Linux home folders when the project path is
 * long", Claude Code 2.1.339): asked as the SDK asks (its `v1e`, 0.3.358),
 * by looking for a name one longer. Read once: a filesystem's limit is its
 * own for as long as it is mounted.
 */
let short: boolean | undefined;
const heldShort = (): boolean => {
  if (process.platform !== "linux") {
    return false;
  }
  if (short === undefined) {
    const place = [accountsRoot(), claudeHome()].find((dir) => existsSync(dir));
    try {
      lstatSync(join(place ?? homedir(), "x".repeat(SHORT_SLUG_MAX + 1)));
      short = false;
    } catch (error) {
      short =
        error instanceof Error &&
        "code" in error &&
        error.code === "ENAMETOOLONG";
    }
  }
  return short;
};

/**
 * The folder Claude Code files a project under in `projects/`: the path with
 * every byte other than a letter or digit as `-`, cut at 200 with a hash of
 * the whole path after it, and that cut again with another where names are
 * {@link heldShort}. The SDK's own `jl` and `la` (sdk.mjs 0.3.358).
 */
export const projectSlug = (path: string): string => {
  const slug = longSlug(path);
  if (slug.length <= SHORT_SLUG_MAX || !heldShort()) {
    return slug;
  }
  const end = `-${createHash("sha256").update(path).digest("hex").slice(0, 16)}`;
  return `${slug.slice(0, SHORT_SLUG_MAX - end.length)}${end}`;
};

/** {@link projectSlug} where a name may be as long as Claude Code writes one. */
const longSlug = (path: string): string => {
  const slug = path.replace(/[^a-zA-Z0-9]/gu, "-");
  if (slug.length <= SLUG_MAX) {
    return slug;
  }
  let hash = 0;
  // By UTF-16 unit, as the SDK's `charCodeAt` loop counts.
  for (let index = 0; index < path.length; index += 1) {
    // biome-ignore lint/suspicious/noBitwiseOperators: the SDK's own 32-bit string hash, kept exact
    hash = ((hash << 5) - hash + path.charCodeAt(index)) | 0;
  }
  return `${slug.slice(0, SLUG_MAX)}-${Math.abs(hash).toString(36)}`;
};

/**
 * How one per-session entry sits in a config dir, for session `id`:
 * - `dir`: `<root>/<id>` (a folder of the session's own);
 * - `file`: `<root>/<id><suffix>`;
 * - `prefix`: every name under `<root>` starting `<id><suffix>`;
 * - `project`: under each `projects/<slug>/`, the transcript `<id>.jsonl`,
 *   the folder `<id>/` (subagent transcripts, tool output), and the copies
 *   Claude Code sets aside (`<id>.jsonl.superseded-*`, `.orphaned-<id>-*`).
 */
export type SessionEntry =
  | { kind: "dir"; root: string }
  | { kind: "file"; root: string; suffix: string }
  | { kind: "prefix"; root: string; suffix: string }
  | { kind: "project" };

/**
 * Every entry of a config dir that belongs to one session, from the
 * claude-directory docs' "Application data" table: the transcript and its
 * folder, `tasks/<id>` (the task tools' list, named by the session id),
 * `file-history/<id>` (checkpoints), `session-env/<id>`, `debug/<id>.txt`,
 * `uploads/<id>`, `dev-mods/<id>`, and the legacy `todos/<id>-*` and
 * `image-cache/<id>`. Not here, each per account: `sessions/` and
 * `shell-snapshots/` (one per process, gone at exit), `paste-cache/` and
 * `history.jsonl` (the dir's prompt history).
 */
export const SESSION_ENTRIES: readonly SessionEntry[] = [
  { kind: "project" },
  { kind: "dir", root: "tasks" },
  { kind: "dir", root: "file-history" },
  { kind: "dir", root: "session-env" },
  { kind: "dir", root: "uploads" },
  { kind: "dir", root: "dev-mods" },
  { kind: "dir", root: "image-cache" },
  { kind: "file", root: "debug", suffix: ".txt" },
  { kind: "prefix", root: "todos", suffix: "-" },
];

/**
 * The one store of an account of any provider other than Claude's on this
 * machine: its credential in pi-ai's credential format, keyed by the
 * provider's id (`{ "<provider>": { "type": "oauth" | "api_key", … } }`),
 * owner-only, written and refreshed by the agent alone.
 */
export const accountCredentialPath = (accountId: string): string =>
  join(accountsRoot(), accountId, "credential.json");

/**
 * Beside an account's Claude dir that stays though the account is gone from
 * this machine: the person's own Claude Code stands on it (agent accounts.ts
 * `removeAccountDir`), so the dir is theirs, and no account's from then on.
 */
export const accountLetGoPath = (accountId: string): string =>
  join(accountsRoot(), accountId, "let-go");

/** Every account id with a store on this machine; none for a dir that is the person's now ({@link accountLetGoPath}). */
export const accountStoreIds = (): string[] => {
  try {
    return readdirSync(accountsRoot(), { withFileTypes: true })
      .filter(
        (dir) => dir.isDirectory() && !existsSync(accountLetGoPath(dir.name))
      )
      .map((dir) => dir.name);
  } catch {
    return [];
  }
};

const accountsHaving = (entry: string): string[] =>
  accountStoreIds().filter((id) => existsSync(join(accountsRoot(), id, entry)));

/** The ids of the provider accounts that have a credential store on this machine. */
export const credentialAccountIds = (): string[] =>
  accountsHaving("credential.json");

/**
 * The ids of the Claude accounts that have a config dir on this machine. An
 * account of another provider says so by its own record (`credential.json`,
 * an Antigravity one's {@link agyAccountRecord}), and is never one of these
 * whatever else its dir holds: Claude Code started once with a Google
 * account's dir as its config dir made a `claude` dir there, and that
 * account's limits were asked of Anthropic from then on.
 */
export const accountIds = (): string[] => {
  const others = new Set(credentialAccountIds());
  return accountsHaving("claude").filter(
    (id) => !(others.has(id) || existsSync(agyAccountRecord(id)))
  );
};

/**
 * Every Claude Code config dir on this machine, for a lookup by session id
 * alone (no row to say which dir): {@link claudeHome}, each account's own
 * dir, and any the process was pointed at (`$CLAUDE_CONFIG_DIR`,
 * comma-separated, or `$XDG_CONFIG_HOME/claude`), each once.
 */
const pointedConfigDirs = (): string[] => {
  const env = process.env.CLAUDE_CONFIG_DIR;
  if (env) {
    return env
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const xdg = process.env.XDG_CONFIG_HOME;
  return xdg ? [join(xdg, "claude")] : [];
};

/** The config dirs of the person's own Claude Code, as far as this process knows them: {@link claudeHome}, and any it was pointed at. */
export const personClaudeDirs = (): string[] => [
  claudeHome(),
  ...pointedConfigDirs(),
];

export const claudeConfigDirs = (): string[] => [
  ...new Set([...personClaudeDirs(), ...accountIds().map(accountConfigDir)]),
];

export interface ClaudeFile {
  path: string;
  /** The path component immediately after `projects/`. */
  project: string;
}

async function walk(
  root: string,
  project: string | null,
  out: ClaudeFile[]
): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return; // a projects dir that vanished mid-walk is not an error
  }
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) {
      await walk(full, project ?? entry.name, out);
    } else if (entry.name.endsWith(".jsonl")) {
      out.push({ path: full, project: project ?? "unknown" });
    }
  }
}

/**
 * Every `*.jsonl` under each Claude config dir's `projects/`, with its
 * project name, and each one kept that stands in none of them any more
 * ({@link keptClaudeDir}).
 */
export const listClaudeFiles = async (): Promise<ClaudeFile[]> => {
  const files: ClaudeFile[] = [];
  const standing = new Set<string>();
  for (const dir of claudeConfigDirs()) {
    const from = files.length;
    await walk(join(dir, "projects"), null, files);
    for (const { path } of files.slice(from)) {
      standing.add(relative(dir, path));
    }
  }
  const kept: ClaudeFile[] = [];
  await walk(join(keptClaudeDir(), "projects"), null, kept);
  return [
    ...files,
    ...kept.filter(
      ({ path }) => !standing.has(relative(keptClaudeDir(), path))
    ),
  ];
};

/**
 * Every pi session file on the machine: pi keeps one dir of sessions, whichever
 * account a session ran on (agent pi-accounts.ts `accountRuntime`), a folder per
 * cwd under its agent dir's `sessions/` (agent pi-services.ts `piSessionPath`).
 */
export const listPiFiles = async (): Promise<string[]> => {
  const files: ClaudeFile[] = [];
  await walk(join(piAgentDir(), "sessions"), null, files);
  return files.map((file) => file.path);
};
