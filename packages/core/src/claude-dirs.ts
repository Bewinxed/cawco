/**
 * The browser-safe half of `paths/claude.ts`, which owns every Claude Code dir: the
 * names a dashboard, a hub message or a shell script needs, with no
 * `node:fs` behind them. `paths/claude.ts` builds every real path on a machine from
 * these, and nothing else spells Claude Code's dir name
 * (`bun run claude-paths:check`).
 */

/** Claude Code's dir name, in a home (the user layer) and in a project. */
const CLAUDE_DIR = ".claude";

/**
 * The user layer as a person reads it on any machine: `~/.claude`.
 * @public Read by name by scripts/words-swift.ts.
 */
export const USER_LAYER_LABEL = `~/${CLAUDE_DIR}`;

/**
 * The user layer as a POSIX shell script names it on the machine it runs on:
 * `${HOME}/.claude`, the same dir paths/claude.ts `claudeHome` is.
 */
export const USER_LAYER_SHELL = `\${HOME}/${CLAUDE_DIR}`;

/** A path under the user layer, as a person reads it: `~/.claude/skills/x`. */
export const userLayerLabel = (...parts: string[]): string =>
  [USER_LAYER_LABEL, ...parts].join("/");

/**
 * A path inside a project's own Claude Code dir, relative to the project:
 * `.claude/skills`, `.claude/settings.json`. Claude Code reads a project's
 * skills, settings and subagents there whichever config dir it runs in.
 */
export const projectClaudeRelative = (...parts: string[]): string =>
  [CLAUDE_DIR, ...parts].join("/");

/** The file name paths/claude.ts gives the `.claude.json` beside or inside a config dir. */
export const CLAUDE_JSON_NAME = `${CLAUDE_DIR}.json`;

/** The dir name `paths.ts` joins onto a home or a project. */
export const CLAUDE_DIR_NAME = CLAUDE_DIR;

/**
 * Where the trees behind a dir of CawCo-written trees live: beside that dir,
 * `<parent>/.cawco-trees/<dir name>/` (paths/claude.ts `treeStoreOf`). Each entry of
 * the dir (a fleet skill, a vendored plugin) is a relative link into it,
 * swapped with one rename (agent tree-swap.ts), so a session never reads a
 * missing or half-written tree. Kept outside the dir itself because OpenCode
 * finds skills with `**\/SKILL.md` and follows dot dirs. In `~/.claude` it
 * holds the fleet's skills, which every session reads; in a project's
 * `.claude`, the skills placed there. Here, with the names, so the
 * boundary's host names it too.
 */
export const TREE_STORE_DIR = ".cawco-trees";

/** A project's skills dir, relative to the project: where Claude Code and OpenCode read its skills, and where the fleet places a project's skills (paths/claude.ts `placedSkillsDir`). */
export const PROJECT_SKILLS = projectClaudeRelative("skills");

/**
 * What the fleet sync places in a project that a harness loads, relative to
 * the project: its skills dir ({@link PROJECT_SKILLS}) and the tree store
 * beside it that its links land in ({@link TREE_STORE_DIR}). In a workspace's clone each is held
 * read only (clone-denies.ts `cloneDenies`).
 */
export const PLACED_SYNCED: readonly string[] = [
  PROJECT_SKILLS,
  projectClaudeRelative(TREE_STORE_DIR),
];

/**
 * The dirs of CawCo's own under its data dir that the fleet sync writes and
 * CawCo's sessions take at their launch (paths/claude.ts, paths/fleet.ts):
 * the fleet's memory, the root whose `.claude` holds its skills and
 * subagents, and its plugins.
 */
export const FLEET_MEMORY_DIR = "fleet-memory";
export const FLEET_CLAUDE_DIR = "fleet-claude";
export const FLEET_PLUGINS_DIR = "fleet-plugins";

/**
 * CawCo's data dir as a person reads it on any machine (paths/roots.ts
 * `cawcoDataDir`, `$XDG_DATA_HOME/cawco`, by default this).
 */
const CAWCO_DATA_LABEL = "~/.local/share/cawco";

/** A path under the fleet's memory dir, as a person reads it: `~/.local/share/cawco/fleet-memory/memories/x.md`. */
export const fleetMemoryLabel = (...parts: string[]): string =>
  [CAWCO_DATA_LABEL, FLEET_MEMORY_DIR, ...parts].join("/");

/** A path under the `.claude` of the fleet's root, as a person reads it: `~/.local/share/cawco/fleet-claude/.claude/skills/x`. */
export const fleetClaudeLabel = (...parts: string[]): string =>
  [CAWCO_DATA_LABEL, FLEET_CLAUDE_DIR, CLAUDE_DIR, ...parts].join("/");

/** A path under the fleet's plugins dir, as a person reads it. */
export const fleetPluginsLabel = (...parts: string[]): string =>
  [CAWCO_DATA_LABEL, FLEET_PLUGINS_DIR, ...parts].join("/");

/** Where the fleet places a project's memory documents, relative to the project (paths/claude.ts `placedMemoryDir`). */
export const PLACED_MEMORY = projectClaudeRelative("rules", "cawco");
