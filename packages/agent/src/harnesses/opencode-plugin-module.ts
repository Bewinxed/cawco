/**
 * CawCo's OpenCode 2.0 plugin: what every OpenCode server CawCo starts loads
 * (named in its launch config's `plugins`), and the source its gate form is
 * computed over ({@link gateForm}). The agent writes it, bundled with the
 * parts of core and of its own it shares (the fleet's hooks, run as pi's
 * are), as `index.js` beside the `settings.json` it reads
 * (opencode-plugin.ts `writePlugin`); it runs in OpenCode's process, so what
 * it takes of the agent's types is only types, and of its machine only the
 * settings.
 *
 * A 2.0 plugin is a directory holding a `package.json` and the module it
 * names, whose default export is `{ id, setup(ctx) }` (a bare file is refused:
 * "configured plugin path must be a directory", observed on 2.0.28). `setup`
 * runs once per location, as the location first boots, with `ctx.location`
 * naming it. It carries every duty 1.x's bridge plugin had, on 2.0's hooks
 * (opencode.ai/v2/docs/build/plugins/migrate-v1):
 *
 * - `ctx.tool.hook("execute.before")`: OpenCode's own session tools held to
 *   the session that calls them, the workspace judge, the fleet's
 *   PreToolUse command hooks (the agent's fleet-harness-set.ts, run as its
 *   fleet-hook-run.ts runs them for pi), and the session credential stamped
 *   into each `cawco_*` MCP call, and each browser call of a session in no
 *   workspace (`__cawco`). It runs for
 *   every call, the calls a Code Mode program makes through `execute`
 *   included (settled #1: "plugin tool hooks on nested Code Mode calls —
 *   YES, both fire"). A throw refuses the call; assigning `input` replaces
 *   what the tool receives.
 * - `ctx.tool.hook("execute.after")`: the fleet's PostToolUse and
 *   PostToolUseFailure command hooks; each output of a workspace session's
 *   call too long to hand the model, cut as OpenCode cuts it with the full
 *   output saved in the session's own folder (`cutInto`), and what each call
 *   of a Code Mode program answered, written
 *   onto the program's own result as `metadata.calls` (2.0 keeps each call's
 *   name, input and status on the program, `metadata.toolCalls`, never what
 *   it returned). A program that throws still ends `completed`, with
 *   `metadata.error` (observed on 2.0.28), so its calls are written the same
 *   way. A nested call has a call id of its own (2.3.1, anomalyco/opencode
 *   #64324), and no hook names the program that made it, so the calls of one
 *   step's programs are kept together and each program takes its own at its
 *   end, by the tool and input of each row it lists (`takeCalls`).
 * - `ctx.tool.transform`: every location's `shell` (2.0's id for the shell
 *   tool, settled #2) decides at each call where the command runs
 *   ({@link Here}): a workspace's session's through the workspace's executor,
 *   inside its boundary; any other's through the built-in it stands in for,
 *   which asks and runs on the host as it always does. A bounded call is asked
 *   first as the built-in asks, through `ctx.permission.assert` (2.0.29,
 *   anomalyco/opencode#54930: "the same permission engine as built-in tools:
 *   configured rules, saved 'always allow' decisions, and the native approval
 *   prompt"), action `shell` and the command in its metadata: a conversation's
 *   call is the hub's gate's to decide. The tool carries the built-in's
 *   description and schema, and a workspace's session is given the boundary's
 *   with each request (`ctx.session.hook("context")`).
 * - `ctx.tool.transform` again, and `ctx.event.subscribe`: every location's
 *   `shell` wrapped so a send of the person's own words (the agent's
 *   {@link SEND_NOW_METADATA} on its prompt, seen as its
 *   `session.inbox.enqueued`) moves the running command aside: its call
 *   answers at once in words that name no one, the command runs on, and its
 *   output reaches the session as a synthetic message when it ends
 *   (`asideShell`).
 * - `ctx.event.subscribe` and `ctx.session.synthetic`: after each compaction
 *   of a CawCo session in this location (its `session.compaction.ended`),
 *   its open items, word for word, read from the hub's `open_items` tool
 *   with the session's credential, as synthetic input that starts no turn
 *   (`listOpenItems`), as Claude Code's SessionStart hook on `compact` and
 *   pi's `compaction_end` list theirs. OpenCode 2 has no
 *   `experimental.session.compacting` hook (1.x's); its 2.0 hook on the
 *   summary request, `ctx.session.hook("compaction")`, would hand the
 *   records to the summary model to reword, where this lists them as they
 *   are.
 * - `ctx.session.hook("experimental.model.resolve")` and `("retry")`, on a
 *   server that runs a workspace's sessions on the person's own sign-ins: its
 *   copy of the one a model request uses is brought up to date first
 *   (`keepSignInsFresh`); `ctx.rpc`, on the others, reads one of the
 *   person's for the agent, so that it is renewed when it is due.
 * - `ctx.shell.hook("create.before")`: every shell a session's `shell` call
 *   opens acts as that session (its instance and credential, for `cawco
 *   tool` and git), and none gets the server's password or CawCo's wiring.
 *   The hook names no session, so the session is the one whose `shell` call
 *   with this very command was just made in this location.
 * - The fleet's OpenCode plugins and its project's placed at the location
 *   (the agent's fleet-harness-config.ts), each module's `setup` handed
 *   this location's `ctx` before CawCo's own hooks register.
 * - `ctx.mcp.transform`: the fleet's MCP servers and the project's CawCo placed; every fleet
 *   server with a command reached through the location's MCP gate on the
 *   agent (mcp-gate.ts), which runs it on the host at its first call,
 *   chrome-devtools through the workspace's browser door, else the calling
 *   session's own, as Claude Code's and pi's sessions reach them; and every other
 *   local server started on the machine's own data dir.
 *
 * Which workspace holds a location's folder, and where each of its sessions
 * works, are asked at each use ({@link Here}) and kept nowhere.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { CODE_MODE_TOOL } from "@cawco/core/ask-tools";
import { QUIET_MS } from "@cawco/core/bounded";
import { callsBrowserTool } from "@cawco/core/browser-tool";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { type FleetMcpConfig, placeKeyOf } from "@cawco/core/fleet";
import {
  folderGateId,
  locationQuery,
  PERSON_SIGN_IN_PREFIX,
} from "@cawco/core/gateway-paths";
import {
  type HookEvent,
  type HookVerdict,
  hookToolCall,
  hookToolInputBack,
} from "@cawco/core/hooks";
import { SESSION_WIRING } from "@cawco/core/session-env";
import { shortId } from "@cawco/core/short-id";
import { signalGroup, spawnedPid } from "@cawco/core/signal";
import { fittingName } from "@cawco/core/state-file";
import { planModeWords } from "@cawco/core/words/plan-mode";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import type * as Judge from "@cawco/core/workspace-judge";
import { hubClient, refusalText, unwrap } from "@cawco/hub/client";
import { Agent, type Plugin } from "@opencode/plugin";
import type { FleetHarnessSet } from "../fleet-harness-set";
import { dueHooks, runFleetHooks } from "../fleet-hook-run";
import type { FleetMcpSet } from "../fleet-mcp-set";
import type { FleetPlaceSet } from "../fleet-place-set";
import type { SetHarnessConfig, SetHook } from "../fleet-set-rows";
import { newestOf } from "../newest-file";
import type { HeldCredential } from "./opencode-credentials";
import { denyingRule, ownVerdict, shellRequests } from "./opencode-own-rules";
import { PERSON_COPY, personSignInsRpc } from "./opencode-person-sign-ins";
import { ASKED_BY_RULE } from "./opencode-rules";

/**
 * Everything the plugin takes of the agent that is not a type: the machine's
 * paths and CawCo's names, written by the agent as `settings.json` beside the
 * module (opencode-plugin.ts `pluginSettings`), so a change to any of them is
 * a new plugin directory and a new gate form.
 */
export interface PluginSettings {
  /** The browser tool's name among the fleet's servers: one of the person's own under it launches nowhere, as it would drive a Chrome of its own. */
  chromeDevtools: string;
  commandAsideAfterMs: number;
  /** Every place the file of this agent's OpenCode sessions' credentials, by session, may be: the newest is read. */
  credentialsFiles: readonly string[];
  /** The metadata of the note that ends a session's commands in the background. */
  endsCommandsMetadata: string;
  /** The fleet's hooks and OpenCode plugins as the agent's last sync wrote them. */
  fleetHarnessSet: string;
  /** The fleet's MCP servers as the agent's last sync wrote them. */
  fleetMcp: string;
  /** Each place's file of the project rows its sessions take. */
  fleetPlaces: string;
  /** The fleet's MCP servers as OpenCode runs them, by name (the agent's opencode-plugin.ts `OPENCODE_FLEET_MCP`). */
  fleetServers: string;
  /** The gateway's path to a workspace's MCP gate. */
  gatePrefix: string;
  /** Every place the key the agent's gateway's hosted MCP servers answer to may be: the newest is read. */
  hostKeyFiles: readonly string[];
  /** The agent's gateway, where the hub's tools and the MCP gate are reached. */
  hubBase: string;
  /** The workspace judge's file name in a workspace's state dir. */
  judgeScript: string;
  /** The data dir every shell and local MCP server of every server reads as `XDG_DATA_HOME`. */
  machineData: string;
  /** How long an MCP server gets to start and list its tools, ms. */
  mcpConnectMs: number;
  /** The hub's tool that lists a session's open items. */
  openItemsTool: string;
  /** The plugin's id. */
  pluginId: string;
  /** The location the agent reads through, where every MCP server is off. */
  quietDir: string;
  /** The metadata the agent puts on a send of the person's own words. */
  sendNowMetadata: string;
  /** The folder of a workspace's state dir that holds a session's saved outputs. */
  spillsDirName: string;
  /** The workspace policy's file name in a workspace's state dir. */
  workspacePolicyName: string;
  /** The records of the workspaces the agent has cut. */
  workspaces: string;
}

/** The `shell` description the model reads in a session a workspace's boundary holds. */
const BOUNDED_SHELL_DESCRIPTION =
  "Runs a bash command inside this workspace's boundary, in the session's directory unless workdir says otherwise. The command can write only the clone, $TMPDIR (the workspace's own scratch dir: temp files go there, not /tmp) and the workspaces' own package cache; it reads nothing in the home dir outside the clone, toolchains and the user's git config, and none of the credentials CawCo, the harnesses and the machine's tools keep; it reaches any public host but none of the owner's machines (cawco tools reaches the hub's tools); it sees and signals only this workspace's processes, and cannot reach the service manager. Each call is a fresh shell. The output is stdout and stderr together, cut at 30000 characters.";

/** The `shell` input the model is given there: what {@link runShell} takes. */
const BOUNDED_SHELL_INPUT = {
  type: "object",
  properties: {
    command: { type: "string", description: "The command to run" },
    timeout: {
      type: "integer",
      minimum: 0,
      description:
        "Milliseconds before the command is killed: 120000 unless given, at most 600000",
    },
    workdir: {
      type: "string",
      description:
        "The directory to run in; the session's directory unless given",
    },
    description: {
      type: "string",
      description: "What the command does, in 5-10 words",
    },
  },
  required: ["command"],
};

/** The `metadata.source` of the synthetic input that lists a session's open items after its compaction. */
const OPEN_ITEMS_SOURCE = "cawco-open-items";

/** A JSON file's parse, as it stands; `unknown` until a check says what it is. */
const parsed = (file: string): unknown =>
  JSON.parse(readFileSync(file, "utf8"));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const settings: PluginSettings = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("./settings.json", import.meta.url)),
    "utf8"
  )
);

// This server's password authenticates every request to it: no shell or MCP
// server it starts inherits it.
delete process.env.OPENCODE_SERVER_PASSWORD;

// Where this server saves a tool output it cuts (its own data dir's
// `opencode/tool-output`, observed on 2.0.28): every session's, which the
// judge denies each workspace session.
const toolOutput = join(
  process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
  "opencode",
  "tool-output"
);
const realOf = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const said = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
// Where every workspace's clone is cut (the agent's createWorkspace).
const worktrees = realOf(join(homedir(), ".worktrees"));

/** A workspace and the clone it holds. */
interface Holding {
  id: string;
  root: string;
}

/** Whether `error` says there is nothing at the path, which any other failure to read it does not. */
const isAbsent = (error: unknown): boolean =>
  isRecord(error) && error.code === "ENOENT";

// The workspace whose clone holds `directory`, by the records the agent keeps
// for it outside the clone: `create.json`, written before the clone is cut and
// removed only with it, and the running boundary's `boundary.json`, the first
// that names a path. The clone itself or any directory inside it, both at
// their real paths, whole path segments only; of clones inside one another,
// the deepest (the agent's cloneHolding, workspace-records.ts). A
// workspace whose records are damaged, so that none names its clone, still
// holds a directory inside a clone cut for it (`~/.worktrees/<repo>-<id8>`):
// that is refused, never run outside its boundary.
const viewWorkspace = process.env[CAWCO_ENV.viewWorkspace];

/** The folder a workspace's record names; a record that names none is thrown as unreadable. */
const pathIn = (file: string): string => {
  const record = parsed(file);
  if (!(isRecord(record) && typeof record.path === "string")) {
    throw new Error("it names no folder");
  }
  return record.path;
};

const viewHolding = (id: string, directory: string): Holding | undefined => {
  let path: string;
  try {
    path = pathIn(`${settings.workspaces}/${id}/create.json`);
  } catch (error) {
    throw new Error(
      `cawco: workspace ${id}'s record could not be read (${said(error)}), so this did not run.`,
      { cause: error }
    );
  }
  const root = realOf(path);
  const at = realOf(directory);
  if (at === root || at.startsWith(`${root}/`)) {
    return { id, root };
  }
  // The location the agent reads through runs no session's tools.
  if (at === realOf(settings.quietDir)) {
    return undefined;
  }
  throw new Error(
    `cawco: ${directory} is outside ${root}, the folder workspace ${id}'s server serves, so this did not run.`
  );
};

/** The folder `id`'s records name, and what damages them when none does. */
const recordedPath = (
  id: string
): { damage?: string; path: string | undefined } => {
  let damage: string | undefined;
  for (const name of ["create.json", "boundary.json"]) {
    const file = `${settings.workspaces}/${id}/${name}`;
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if (!isAbsent(error)) {
        damage ??= `${file} could not be read (${said(error)})`;
      }
      continue;
    }
    try {
      const record: unknown = JSON.parse(text);
      if (record === null) {
        throw new TypeError("it is null");
      }
      if (isRecord(record) && typeof record.path === "string") {
        return { path: record.path };
      }
    } catch (error) {
      damage ??= `${file} is damaged (${said(error)})`;
    }
  }
  return { path: undefined, ...(damage ? { damage } : {}) };
};

/** Workspace `id` when the folder at `path`, its recorded one, holds `at`, a real path. */
const holdingAt = (
  id: string,
  path: string,
  at: string
): Holding | undefined => {
  // A Linux view of a folder (the agent's layer.ts) is the person's folder
  // at its own path, shared with every other view of it and the person's
  // own sessions: it holds no directory here.
  if (formOf(id) === "overlay") {
    return undefined;
  }
  const root = realOf(path);
  return at === root || at.startsWith(`${root}/`) ? { id, root } : undefined;
};

/** Workspace `id` when it holds `directory`, by its own records; none when they are gone or name another folder. */
const holdingOf = (id: string, directory: string): Holding | undefined => {
  if (viewWorkspace) {
    return id === viewWorkspace ? viewHolding(id, directory) : undefined;
  }
  const { path } = recordedPath(id);
  return path === undefined
    ? undefined
    : holdingAt(id, path, realOf(directory));
};

const workspaceOf = (directory: string): Holding | undefined => {
  // A server a workspace's Linux view runs (the agent's opencode.ts
  // #ensureView), entered into the view: every session of it is that
  // workspace's, in its folder at the folder's own path, where every other
  // view's and the person's own sessions are too, so no path names it. A
  // directory outside that folder is refused, never run outside its boundary.
  if (viewWorkspace) {
    return viewHolding(viewWorkspace, directory);
  }
  let ids: string[] = [];
  try {
    ids = readdirSync(settings.workspaces);
  } catch (error) {
    if (isAbsent(error)) {
      return undefined;
    }
    throw new Error(
      `cawco: this machine's workspaces could not be read (${said(error)}), so this did not run.`,
      { cause: error }
    );
  }
  const at = realOf(directory);
  let found: Holding | undefined;
  const damaged: { damage: string; id: string }[] = [];
  for (const id of ids) {
    const { path, damage } = recordedPath(id);
    if (path === undefined) {
      if (damage) {
        damaged.push({ id, damage });
      }
      continue;
    }
    const holding = holdingAt(id, path, at);
    if (holding && !(found && found.root.length >= holding.root.length)) {
      found = holding;
    }
  }
  if (found) {
    return found;
  }
  const [top] = (
    at.startsWith(`${worktrees}/`) ? at.slice(worktrees.length + 1) : ""
  ).split("/");
  const hit = damaged.find(({ id }) => top?.endsWith(`-${shortId(id)}`));
  if (hit) {
    throw new Error(
      `cawco: workspace ${hit.id}'s record is damaged: ${hit.damage}. Archive the workspace to remove it.`
    );
  }
  return undefined;
};

/** The form of a workspace's view of its folder, when its `layer.json` says one. */
const formOf = (id: string): unknown => {
  try {
    const layer = parsed(`${settings.workspaces}/${id}/layer.json`);
    return isRecord(layer) ? layer.form : undefined;
  } catch {
    return undefined;
  }
};

/** A running boundary's record: the executor that runs a command inside it, and the prefix that runs a hook. */
interface HeldBoundary {
  exec: string;
  path: string;
  prefix?: string;
}

// The workspace's boundary as it stands at the call. None means the command
// does not run: never the built-in shell, which would run it outside.
const boundaryOf = (id: string, root: string): HeldBoundary => {
  let held: unknown;
  try {
    held = parsed(`${settings.workspaces}/${id}/boundary.json`);
  } catch (error) {
    throw new Error(
      `cawco: workspace ${id}'s boundary could not be read (${said(error)}), so this command did not run. The workspace's next session starts it again.`,
      { cause: error }
    );
  }
  if (
    !isRecord(held) ||
    typeof held.path !== "string" ||
    realOf(held.path) !== root ||
    typeof held.exec !== "string"
  ) {
    throw new Error(
      `cawco: workspace ${id}'s boundary record does not name this clone, so this command did not run.`
    );
  }
  return {
    exec: held.exec,
    path: held.path,
    ...(typeof held.prefix === "string" ? { prefix: held.prefix } : {}),
  };
};

// Workspace `id`'s judge and policy; what cannot be read refuses
// `refusing` (a tool's name, a request).
const judgeOf = async (
  id: string,
  refusing: string
): Promise<{ judge: typeof Judge; policy: Judge.Policy }> => {
  const state = `${settings.workspaces}/${id}`;
  const script = `${state}/${settings.judgeScript}`;
  try {
    // Named by what it holds: a module is imported once in a server's life,
    // and the agent writes a newer build's judge at the same path.
    const build = createHash("sha256").update(readFileSync(script));
    const judge: typeof Judge = await import(
      `${script}?build=${build.digest("hex")}`
    );
    return {
      judge,
      policy: judge.readPolicy(`${state}/${settings.workspacePolicyName}`),
    };
  } catch (error) {
    throw new Error(
      `cawco: ${refusing} was refused: workspace ${id}'s file policy could not be read (${said(error)}).`,
      { cause: error }
    );
  }
};

// Judges a call of workspace `id`'s session by the workspace's policy, and
// throws its refusal. A judge or policy that cannot be read refuses it too.
const judgeIn = async (
  id: string,
  tool: string,
  input: unknown,
  directory: string
): Promise<void> => {
  const { judge, policy } = await judgeOf(id, tool);
  const verdict = judge.judgeCall(policy, {
    harness: "opencode",
    tool,
    input,
    cwd: directory,
    toolOutput,
  });
  if (!verdict.ok) {
    throw new Error(verdict.reason);
  }
};

// Refuses a bounded session's model request, by throwing, while an
// AGENTS.md or CLAUDE.md OpenCode reads from the clone's root down to `directory` leads
// out of what workspace `id` reads: OpenCode rereads one that changes, into
// the turn's next request (the probe's `oc-midturn-watch`), with no tool
// call between for the judge to refuse.
const judgeInstructionsIn = async (
  id: string,
  directory: string
): Promise<void> => {
  const { judge, policy } = await judgeOf(id, "this request");
  const verdict = judge.judgeInstructions(policy, {
    harness: "opencode",
    cwd: directory,
    reading: [],
    refusing: "this request",
  });
  if (!verdict.ok) {
    throw new Error(verdict.reason);
  }
};

// OpenCode's own cut of a tool output too long to hand the model, as 2.6.7
// runs it (packages/core/src/tool-output.ts `truncate`: its default 2000
// lines and 51200 bytes, the start and the end kept, each up to half of
// both, and "[lines A-B of N cut (…); full output saved to <file>]" between
// them), done here for a workspace session's call so the full output is saved
// in the session's own folder: the server's tool-output dir holds every
// session's, and no workspace reads it. OpenCode cuts only after every
// `execute.after` hook has run, and leaves alone a result whose metadata
// names `truncated` ("if (result.metadata?.truncated !== undefined) return
// result"), so the result this answers is never cut again.
// @limit external: OpenCode's own cut of a tool's output, 2000 lines or 51,200 bytes, which this reproduces for a workspace session's call (packages/core/src/tool-output.ts MAX_LINES)
const OUTPUT_LINES = 2000;
// @limit external: OpenCode's own cut of a tool's output, 2000 lines or 51,200 bytes, which this reproduces for a workspace session's call (packages/core/src/tool-output.ts MAX_BYTES)
const OUTPUT_BYTES = 51_200;

/** What a tool call answers. */
interface ToolResult {
  content?: string | readonly ContentBlock[];
  metadata?: Readonly<Record<string, unknown>>;
  output?: unknown;
}
type ContentBlock =
  | { type: "text"; text: string }
  | { type: "file"; uri: string; mime: string; name?: string };

const contentOf = (result: ToolResult): readonly ContentBlock[] =>
  typeof result.content === "string" || result.content === undefined
    ? [{ type: "text", text: String(result.content ?? "") }]
    : result.content;

const textOfBlocks = (content: readonly ContentBlock[]): string =>
  content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n");

// The session's own folder in workspace `id` (the agent's workspaceSpillDir,
// made as the session spawned), which its boundary reads, its shell too (a
// line longer than `read` shows is read by the shell); none for a session
// CawCo did not launch, whose output OpenCode cuts as it always does.
const spillFolder = (id: string, instanceId: string): string | undefined => {
  const folder = `${settings.workspaces}/${id}/${settings.spillsDirName}/${instanceId}`;
  return existsSync(folder) ? folder : undefined;
};

/** Each end of a cut output keeps up to half of both limits. */
const END_LINES = OUTPUT_LINES / 2;
const END_BYTES = OUTPUT_BYTES / 2;
const LINE_BREAK = 10;
/** A line break that ends a text. */
const LAST_BREAK = /\r?\n$/u;

/** Whether the byte at `index` goes on with a UTF-8 character begun before it. */
const midCharacter = (bytes: Buffer, index: number): boolean =>
  index < bytes.length && Math.floor(bytes[index] / 64) === 2;

/** Where the kept start ends: after its lines, or at its bytes' last line break; inside a line only when that would drop more than half of it. */
const startEnd = (bytes: Buffer): number => {
  let end = 0;
  for (let line = 0; line < END_LINES; line += 1) {
    const next = bytes.indexOf(LINE_BREAK, end);
    if (next === -1 || next >= END_BYTES) {
      const lineEnd = bytes.lastIndexOf(LINE_BREAK, END_BYTES - 1) + 1;
      if (lineEnd > END_BYTES / 2) {
        return lineEnd;
      }
      let cut = Math.min(END_BYTES, bytes.length);
      while (midCharacter(bytes, cut)) {
        cut -= 1;
      }
      return cut;
    }
    end = next + 1;
  }
  return end;
};

/** Where the kept end starts, by the same rule from the other side. */
const endStart = (bytes: Buffer): number => {
  const from = Math.max(0, bytes.length - END_BYTES);
  let start = bytes.length - (bytes.at(-1) === LINE_BREAK ? 1 : 0);
  for (let line = 0; line < END_LINES; line += 1) {
    const previous = start > 0 ? bytes.lastIndexOf(LINE_BREAK, start - 1) : -1;
    if (previous < from - 1) {
      if (from === 0 || bytes[from - 1] === LINE_BREAK) {
        return from;
      }
      const lineStart = bytes.indexOf(LINE_BREAK, from) + 1;
      if (
        lineStart > 0 &&
        lineStart < bytes.length &&
        lineStart - from < (bytes.length - from) / 2
      ) {
        return lineStart;
      }
      let cut = from;
      while (midCharacter(bytes, cut)) {
        cut += 1;
      }
      return cut;
    }
    start = previous;
  }
  return start + 1;
};

/** How many lines `text` has, an empty one after a last line break not counted. */
const linesIn = (text: string): number =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

const sizeWords = (bytes: number): string => {
  const kb = bytes / 1024;
  if (kb < 1) {
    return bytes === 1 ? "1 byte" : `${bytes} bytes`;
  }
  return kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
};

/** `text`'s start and end as OpenCode keeps them, and between them what was cut and that `file` holds it whole. */
const cutText = (text: string, file: string): string => {
  const bytes = Buffer.from(text, "utf-8");
  const headEnd = startEnd(bytes);
  const tailStart = endStart(bytes);
  const head = bytes.subarray(0, headEnd).toString("utf-8");
  const tail = bytes.subarray(tailStart).toString("utf-8");
  const total = linesIn(text);
  const headInLine = head !== "" && !head.endsWith("\n");
  const tailInLine =
    tail !== "" && tailStart > 0 && bytes[tailStart - 1] !== LINE_BREAK;
  const first = head.split("\n").length;
  const last = total - linesIn(tail) + (tailInLine ? 1 : 0);
  const range = first === last ? `line ${first}` : `lines ${first}-${last}`;
  const note = `[${headInLine || tailInLine ? "part of " : ""}${range} of ${total} cut (${sizeWords(tailStart - headEnd)}); full output saved to ${file}]`;
  return [head, note, tail]
    .filter((part) => part !== "")
    .map((part) => part.replace(LAST_BREAK, ""))
    .join("\n\n");
};

/** Every text block of `content` as one text, a line break between two unless the first ends in one. */
const joinedText = (content: readonly ContentBlock[]): string => {
  let joined = "";
  for (const block of content) {
    if (block.type === "text") {
      joined +=
        joined === "" || joined.endsWith("\n") ? block.text : `\n${block.text}`;
    }
  }
  return joined;
};

/** `content` with its text blocks as the one `text`, where the first was; files keep their places. */
const withText = (
  content: readonly ContentBlock[],
  text: string
): ContentBlock[] => {
  const first = content.findIndex((block) => block.type === "text");
  return content.flatMap((block, index): ContentBlock[] => {
    if (block.type !== "text") {
      return [block];
    }
    return index === first ? [{ ...block, text }] : [];
  });
};

// `result` cut as OpenCode cuts it, its full output saved as `name` in the
// folder `folderOf` answers (asked only for a result to cut); as it is, its
// metadata marked, when nothing needs cutting or the session has no folder.
const cutInto = async (
  result: ToolResult,
  name: string,
  folderOf: () => Promise<string | undefined>
): Promise<ToolResult> => {
  if (result.metadata?.truncated !== undefined) {
    return result;
  }
  const content = contentOf(result);
  const text = joinedText(content);
  if (
    linesIn(text) <= OUTPUT_LINES &&
    Buffer.byteLength(text, "utf-8") <= OUTPUT_BYTES
  ) {
    return { ...result, metadata: { ...result.metadata, truncated: false } };
  }
  const folder = await folderOf();
  if (!folder) {
    return result;
  }
  const file = `${folder}/tool_${name.replace(/[^A-Za-z0-9_-]/gu, "_")}`;
  writeFileSync(file, text);
  return {
    ...result,
    content: withText(content, cutText(text, file)),
    metadata: { ...result.metadata, truncated: true, outputPath: file },
  };
};

// Each session's CawCo identity, by OpenCode session id, as the agent records
// it when the session opens, with its doors to the container runtimes
// (DOCKER_HOST, CONTAINER_HOST: agent session-containers.ts) and a
// host-scope delegate's scratch dir, its TMPDIR (agent host-scratch.ts).
const sessionRecord = (
  sessionID: string
): Partial<HeldCredential> | undefined => {
  const file = newestOf(settings.credentialsFiles);
  if (file === undefined) {
    return undefined;
  }
  const stored: Record<string, HeldCredential | undefined> = JSON.parse(
    readFileSync(file, "utf8")
  );
  return stored[sessionID];
};
/** {@link sessionRecord}, none when the records can't be read. */
const sessionHeld = (
  sessionID: string
): Partial<HeldCredential> | undefined => {
  try {
    return sessionRecord(sessionID);
  } catch {
    return undefined;
  }
};

const sessionEnv = (sessionID: string): Record<string, string> => {
  const held = sessionHeld(sessionID);
  return held
    ? {
        ...held.containerEnv,
        ...(held.tmp ? { TMPDIR: held.tmp } : {}),
        ...(held.instanceId ? { [CAWCO_ENV.instanceId]: held.instanceId } : {}),
        // None in an entry on THE OLD WAY (session-credential.ts).
        ...(held.credentialEnv ??
          (held.credential
            ? { [CAWCO_ENV.sessionCredential]: held.credential }
            : {})),
      }
    : {};
};
// What every shell and local MCP server gets: the machine's own data dir, no
// password, none of CawCo's wiring but what the session's own tools read, and
// no word on who the session is, which `sessionEnv` says over it.
const cleanEnv = (
  env: Record<string, string | undefined>
): Record<string, string | undefined> => {
  Reflect.deleteProperty(env, "OPENCODE_SERVER_PASSWORD");
  for (const name of Object.keys(env)) {
    if (name.startsWith("CAWCO_") && !SESSION_WIRING.includes(name)) {
      Reflect.deleteProperty(env, name);
    }
  }
  env.XDG_DATA_HOME = settings.machineData;
  return env;
};
const withoutSecret = (input: unknown): unknown => {
  if (!isRecord(input)) {
    return input;
  }
  const { __cawco, ...rest } = input;
  return rest;
};

// @limit external: Claude Code's BASH_MAX_OUTPUT_LENGTH, default 30000 (https://code.claude.com/docs/en/env-vars); OpenCode's bash output is held to the same
const OUTPUT_LIMIT = 30_000;

/** What `shell` is called with. */
interface ShellInput {
  command: string;
  description?: string;
  timeout?: number;
  workdir?: string;
}

/** A tool call's context, as far as the shell reads it. */
interface CallContext {
  readonly agent: string;
  readonly id: string;
  readonly messageID: string;
  readonly progress: (update: Record<string, unknown>) => Promise<void>;
  readonly sessionID: string;
  readonly signal: AbortSignal;
}

// Runs `file args` as one `shell` call of the session: its env, its
// timeout and abort, its output cut at OUTPUT_LIMIT.
const runShell = async (
  file: string,
  args: string[],
  input: ShellInput,
  context: CallContext,
  directory: string
): Promise<ToolResult> => {
  // @limit external: Claude Code's BASH_MAX_TIMEOUT_MS, default 600000 (https://code.claude.com/docs/en/env-vars); OpenCode is held to the same
  const timeout = Math.min(input.timeout ?? 120_000, 600_000);
  const env = {
    ...cleanEnv({ ...process.env }),
    ...sessionEnv(context.sessionID),
  };
  const child = spawn(file, args, {
    cwd: input.workdir ?? directory,
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const take = (chunk: Buffer): void => {
    output += chunk.toString();
  };
  child.stdout.on("data", take);
  child.stderr.on("data", take);
  // Its own group (`detached`), told to end first: the executor then ends the
  // command inside the boundary (boundary/exec.ts), which one killed outright
  // leaves running there. Killed when it is still there after a quiet spell.
  let kill: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => {
    const leader = spawnedPid(child);
    if (leader === undefined || kill !== undefined) {
      return;
    }
    signalGroup(leader, "SIGTERM");
    kill = setTimeout(() => signalGroup(leader, "SIGKILL"), QUIET_MS);
  };
  let timedOut = false;
  const timer = setTimeout(() => {
    // Not once its turn was cut: what ends it then is the cut.
    timedOut = !context.signal.aborted;
    stop();
  }, timeout);
  context.signal.addEventListener("abort", stop, { once: true });
  const exit = await new Promise<number | NodeJS.Signals | null>((resolve) => {
    child.on("error", (error) => {
      output += String(error);
      resolve(127);
    });
    child.on("close", (code, signal) => resolve(code ?? signal));
  });
  clearTimeout(timer);
  clearTimeout(kill);
  context.signal.removeEventListener("abort", stop);
  const cut =
    output.length > OUTPUT_LIMIT
      ? `${output.slice(0, OUTPUT_LIMIT)}\n[output cut at ${OUTPUT_LIMIT} characters]`
      : output;
  // Cut with its turn: a call that failed, as the built-in's is, with what it
  // had printed for the model's next turn. One that had just ended by itself,
  // or was past its own time, answers.
  if (context.signal.aborted && !timedOut && exit !== 0) {
    throw new Error(
      [cut.trimEnd(), "The turn was interrupted, so this command was stopped."]
        .filter(Boolean)
        .join("\n\n")
    );
  }
  const notes =
    (timedOut ? `\n[killed after ${timeout}ms]` : "") +
    (exit === 0 ? "" : `\n[exit ${exit}]`);
  return {
    content: cut + notes,
    metadata: { exit, description: input.description ?? "" },
  };
};

// The rules files as this server last read each whole (the agent's
// fleet-rules-file.ts): one found damaged is read from here, and the agent
// writes it again.
const heldRules = new Map<string, unknown>();

/** What `file` holds: undefined for one that never was. A missing one it read before is `gone`: lost, and read as it was, or taken away with its place. Throws for one it can't read and never did. */
const rulesIn = <T>(
  file: string,
  gone: "lost" | "taken-away"
): T | undefined => {
  let text: string | undefined;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    if (gone === "taken-away") {
      heldRules.delete(file);
    }
  }
  if (text !== undefined) {
    try {
      heldRules.set(file, JSON.parse(text));
    } catch (error) {
      if (!heldRules.has(file)) {
        throw new Error(
          `cawco: the fleet's rules can't be read here, so nothing they decide goes ahead until they are: ${file}`,
          { cause: error }
        );
      }
    }
  }
  // Written by the agent as `T`, which this server's plugin was built with.
  return heldRules.get(file) as T | undefined;
};

// The file of the deepest place at or above `directory` (the agent's
// fleet-place-set.ts placeSetAt), by the folder as named and as its real
// path: none when no place holds it.
const placeAt = (directory: string): FleetPlaceSet | undefined => {
  const ups = (path: string): string[] => {
    const all: string[] = [];
    for (let at = path; ; at = dirname(at)) {
      all.push(at);
      if (dirname(at) === at) {
        return all;
      }
    }
  };
  for (const folder of new Set([
    ...ups(directory),
    ...ups(realOf(directory)),
  ])) {
    const place = rulesIn<FleetPlaceSet>(
      join(settings.fleetPlaces, fittingName(placeKeyOf(folder), ".json")),
      "taken-away"
    );
    if (place) {
      return place;
    }
  }
  return undefined;
};
// The names of the fleet's servers for `directory`, its own and its
// place's copies: each one with a command goes through the location's MCP
// gate.
const fleetNames = (directory: string): Set<string> =>
  new Set([
    ...Object.keys(
      rulesIn<Partial<FleetMcpSet>>(settings.fleetMcp, "lost")?.servers ?? {}
    ),
    ...Object.keys(fleetServers()),
    ...Object.keys(placeAt(directory)?.mcp ?? {}),
  ]);
// The fleet's servers, by name, as each location runs them. None before the
// first sync, or of a file that can't be read: they decide nothing.
const fleetServers = (): Record<string, Parameters<McpEditor["set"]>[1]> => {
  try {
    return rulesIn(settings.fleetServers, "lost") ?? {};
  } catch {
    return {};
  }
};
// The host key, or none when the agent has made none yet: then no fleet
// server with a command is reached.
const hostKey = (): string | undefined => {
  try {
    return (
      readFileSync(newestOf(settings.hostKeyFiles) ?? "", "utf8").trim() ||
      undefined
    );
  } catch {
    return undefined;
  }
};

/** The fleet's own hooks and OpenCode plugins: none before the first sync. */
const harnessSet = (): Partial<FleetHarnessSet> =>
  rulesIn(settings.fleetHarnessSet, "lost") ?? {};

// The fleet's hooks (the agent's fleet-harness-set.ts hooksAt): the fleet's
// own and those of the place holding `directory`, read at each call so a
// change reaches a running session.
const fleetHooks = (directory: string): SetHook[] => {
  const set = harnessSet();
  if (!set.hooks) {
    return [];
  }
  return [
    ...Object.values(set.hooks),
    ...Object.values(placeAt(directory)?.hooks ?? {}),
  ];
};
// The fleet's OpenCode plugins for `directory` (the agent's
// fleet-harness-set.ts configAt): the fleet's own, then those of the place
// holding it, each a module file the agent's sync made ready (its
// fleet-harness-config.ts).
const fleetPlugins = (
  directory: string
): (SetHarnessConfig & { entry: string })[] => {
  const set = harnessSet();
  if (!set.config) {
    return [];
  }
  return [
    ...Object.values(set.config),
    ...Object.values(placeAt(directory)?.config ?? {}),
  ].flatMap((row) =>
    row.kind === "opencodePlugins" && typeof row.entry === "string"
      ? [{ ...row, entry: row.entry }]
      : []
  );
};
// One placed server as OpenCode takes it (the agent's opencode.ts toOpencodeMcp).
const opencodeMcp = (config: FleetMcpConfig) => {
  const timeout = {
    startup: settings.mcpConnectMs,
    catalog: settings.mcpConnectMs,
  };
  return "url" in config
    ? {
        type: "remote" as const,
        url: config.url,
        oauth: false as const,
        timeout,
        ...(config.headers ? { headers: config.headers } : {}),
      }
    : {
        type: "local" as const,
        command: [config.command, ...(config.args ?? [])],
        timeout,
        ...(config.env ? { environment: config.env } : {}),
      };
};

type Context = Plugin.Context;
type ToolEditor = Parameters<Parameters<Context["tool"]["transform"]>[0]>[0];
type ToolInfo = Parameters<ToolEditor["add"]>[0];

/** `input` as a `shell` call's, which its schema holds to an object with a command. */
const shellInputOf = (input: unknown): ShellInput => {
  if (!(isRecord(input) && typeof input.command === "string")) {
    throw new Error("cawco: a shell call named no command, so it did not run.");
  }
  return {
    command: input.command,
    ...(typeof input.description === "string"
      ? { description: input.description }
      : {}),
    ...(typeof input.timeout === "number" ? { timeout: input.timeout } : {}),
    ...(typeof input.workdir === "string" ? { workdir: input.workdir } : {}),
  };
};

// The location's `shell`, with `host`, the built-in it stands in for. A
// workspace's session is asked as the built-in asks (`shell`, each command in
// it a resource and the whole in its metadata, for CawCo's ask and a
// conversation's gate), then its command runs inside the workspace's
// boundary; any other's runs through `host`, which asks and runs as it always
// does on the host. No call runs without its ask.
//
// Each wait here is followed by a look at the call's signal. OpenCode aborts it
// as the turn is cut, but lets the call go on, and `permission.assert` asks and
// answers for a turn that is over all the same (2.5.1, measured): the command
// ran, its abort told to no listener, and the next ask stood on a turn nobody
// waits for.
const placedShell = (
  here: Here,
  host: ToolInfo,
  permission: Context["permission"]
): ToolInfo => ({
  ...host,
  async execute(call, context) {
    const holding = await here.holding(context.sessionID);
    context.signal.throwIfAborted();
    if (!holding) {
      return await host.execute(call, context);
    }
    const input = shellInputOf(call);
    // A deny or a rejection throws, and the command does not run.
    for (const request of shellRequests(
      input.command,
      input.workdir,
      here.directory
    )) {
      // One after another, as the built-in asks: the first refused ends it.
      await permission.assert({
        sessionID: context.sessionID,
        agent: context.agent,
        source: {
          type: "tool",
          messageID: context.messageID,
          id: context.id,
        },
        action: request.action,
        resources: request.resources,
        save: request.resources,
        metadata: {
          ...request.metadata,
          command: input.command,
          ...(input.description ? { description: input.description } : {}),
          ...(input.workdir ? { workdir: input.workdir } : {}),
        },
      });
      context.signal.throwIfAborted();
    }
    // A session's command: it shows the workspace's notice first.
    return await runShell(
      boundaryOf(holding.id, holding.root).exec,
      ["--session", input.command],
      input,
      context,
      here.directory
    );
  },
});

// Each session's running `shell` calls a send that steers it
// moves aside, by OpenCode session id: each call's move.
const asideShells = new Map<string, Set<() => void>>();
const moveAside = (sessionID: string): void => {
  for (const move of [...(asideShells.get(sessionID) ?? [])]) {
    move();
  }
};
// Each session's commands moved aside that still run, each by what ends it
// with nothing told of its end.
const asideRuns = new Map<string, Set<() => void>>();
const textOf = (result: ToolResult | undefined): string =>
  textOfBlocks(contentOf(result ?? {}));
let asideCount = 0;
// The sends that steer each session and are not read yet, by OpenCode session
// id, each by its inbox id: the inbox is read between steps alone, so a shell
// call that begins with one there would hold it up until it ends.
const steersUnread = new Map<string, Set<string>>();
// Each session's permissions waiting for their answer. OpenCode asks from
// inside the call, so one that waits has begun and its command has not: moved
// aside, the model would hear that it runs, and the question would go.
const asksOpen = new Map<string, Set<string>>();
const moveForSteers = (sessionID: string): void => {
  if (steersUnread.has(sessionID) && !asksOpen.has(sessionID)) {
    moveAside(sessionID);
  }
};
// As a command begins: its call, or the answer it waited on.
const moveOnceBegun = (sessionID: string): ReturnType<typeof setTimeout> =>
  setTimeout(() => moveForSteers(sessionID), settings.commandAsideAfterMs);
type ServerEvent =
  ReturnType<Context["event"]["subscribe"]> extends AsyncIterable<infer Event>
    ? Event
    : never;
// What enters a session's inbox: a send that steers it, or the note that ends
// what it runs in the background.
const heardInbox = ({
  data: { inboxID, item, sessionID },
}: Extract<ServerEvent, { type: "session.inbox.enqueued" }>): void => {
  if (
    item.type === "user" &&
    item.payload.metadata?.[settings.sendNowMetadata] === true
  ) {
    const unread = steersUnread.get(sessionID) ?? new Set<string>();
    steersUnread.set(sessionID, unread.add(inboxID));
    moveForSteers(sessionID);
  } else if (
    item.type === "synthetic" &&
    item.payload.metadata?.[settings.endsCommandsMetadata] === true
  ) {
    for (const end of asideRuns.get(sessionID) ?? []) {
      end();
    }
  }
};
const heardEvent = (event: ServerEvent): void => {
  if (event.type === "session.inbox.enqueued") {
    heardInbox(event);
  } else if (
    event.type === "session.inbox.delivered" ||
    event.type === "session.inbox.cancelled"
  ) {
    const { inboxID, sessionID } = event.data;
    const unread = steersUnread.get(sessionID);
    if (unread?.delete(inboxID) && unread.size === 0) {
      steersUnread.delete(sessionID);
    }
  } else if (event.type === "permission.asked") {
    const { id, sessionID } = event.data;
    const open = asksOpen.get(sessionID) ?? new Set<string>();
    asksOpen.set(sessionID, open.add(id));
  } else if (event.type === "permission.replied") {
    const { requestID, sessionID } = event.data;
    const open = asksOpen.get(sessionID);
    if (open?.delete(requestID) && open.size === 0) {
      asksOpen.delete(sessionID);
      moveOnceBegun(sessionID);
    }
  }
};
// The `shell` `base` is, which a send that steers the session moves aside
// (marked by the agent's `sendNowMetadata`): its call answers at once, in words
// that name no one, while the command runs on, its own abort no longer the
// call's; its end reaches the session as a message of its own carrying its
// output (`session`: the location's ctx.session), which starts a turn when
// none runs. Only the `shell`: an MCP server's tools are called from Code
// Mode programs (`execute`, no tool a plugin's transform is handed),
// whose program reads each call's answer. OpenCode's own move
// (`session.background`) tells the model "User requested that active
// blocking work be moved to the background", which no one did, so CawCo
// never asks it.
const asideShell = (base: ToolInfo, session: Context["session"]): ToolInfo => ({
  name: "shell",
  description: base.description,
  input: base.input,
  ...(base.options ? { options: base.options } : {}),
  async execute(call, context) {
    const input = shellInputOf(call);
    const own = new AbortController();
    const forward = (): void => own.abort(context.signal.reason);
    if (context.signal.aborted) {
      own.abort(context.signal.reason);
    } else {
      context.signal.addEventListener("abort", forward, { once: true });
    }
    let moved = false;
    const running = Promise.resolve().then(() =>
      base.execute(call, {
        ...context,
        signal: own.signal,
        progress: (update) =>
          moved ? Promise.resolve() : context.progress(update),
      })
    );
    const moves = asideShells.get(context.sessionID) ?? new Set<() => void>();
    asideShells.set(context.sessionID, moves);
    return await new Promise((resolve, reject) => {
      const settle = (): void => {
        clearTimeout(began);
        moves.delete(move);
        if (moves.size === 0) {
          asideShells.delete(context.sessionID);
          // One cut while it asked is answered by no one.
          asksOpen.delete(context.sessionID);
        }
        context.signal.removeEventListener("abort", forward);
      };
      const move = (): void => {
        if (moved) {
          return;
        }
        moved = true;
        settle();
        asideCount += 1;
        const id = `cawco-shell-${Date.now().toString(36)}-${asideCount}`;
        const named = `Background command ${id} (${JSON.stringify(input.command)})`;
        resolve({
          content: `Command moved to the background (ID: ${id}) so that a message that arrived while it was running can reach you; it was not interrupted. Its result is delivered to you automatically when it finishes; carry on without waiting for it.`,
          metadata: {
            background: id,
            ...(input.description === undefined
              ? {}
              : { description: input.description }),
          },
        });
        const runs = asideRuns.get(context.sessionID) ?? new Set<() => void>();
        asideRuns.set(context.sessionID, runs);
        let ended = false;
        const end = (): void => {
          ended = true;
          own.abort();
        };
        runs.add(end);
        const over = (): void => {
          runs.delete(end);
          if (runs.size === 0) {
            asideRuns.delete(context.sessionID);
          }
        };
        const tell = async (text: string): Promise<unknown> => {
          over();
          return ended
            ? undefined
            : await session
                .synthetic({
                  sessionID: context.sessionID,
                  text,
                  description: named,
                  metadata: { source: "cawco-shell", id },
                  resume: true,
                })
                .catch((error: unknown) => {
                  console.error(
                    `cawco: telling session ${context.sessionID} that ${named} ended failed: ${said(error)}`
                  );
                });
        };
        running.then(
          // One OpenCode itself moved to the background, at the timeout it
          // was called with, still runs: OpenCode tells its end.
          (result) =>
            result.metadata?.status === "running"
              ? over()
              : tell(`${named} finished. Its output:\n${textOf(result)}`),
          (error: unknown) => tell(`${named} failed: ${said(error)}`)
        );
      };
      moves.add(move);
      const began = moveOnceBegun(context.sessionID);
      running.then(
        (result) => {
          if (moved) {
            return;
          }
          settle();
          // Its words and metadata; not a structured `output`, which this
          // tool declares no schema for (the server refuses such a result).
          const { output: _output, ...answer } = result;
          resolve(answer);
        },
        (error: unknown) => {
          if (moved) {
            return;
          }
          settle();
          reject(error);
        }
      );
    });
  },
});

/** The location a plugin is set up for, and where its sessions' calls run. */
interface Here {
  /** The credential of the CawCo session that `sessionID` is, or works for as a subagent. */
  credentialOf: (sessionID: string) => Promise<string | undefined>;
  directory: string;
  /** The tools the fleet's plugins added here, by id. */
  fleetTools: Set<string>;
  /**
   * The workspace whose boundary holds what the session does here, looked up
   * at each use; none for one that runs on the machine. Throws, in words for
   * the model, for one that runs nowhere.
   */
  holding: (sessionID: string) => Promise<Holding | undefined>;
  /** Whether tool `id` is there, and the MCP server here in whose namespace it is. */
  served: (id: string) => Promise<{
    listed: boolean;
    server: { name: string; namespace: string } | undefined;
  }>;
}

const notRun = (why: string): Error =>
  new Error(
    `cawco: this did not run. ${why} Trying again, or another tool, ends the same way: say so and end your turn.`
  );

// Two say where a session's calls run, and both must: the agent's record of
// the session (for a subagent, of the session that started it, by the parent
// OpenCode's server gave it as it made it), and the records of the workspace
// it names, which say what folder that one holds. One recorded in no workspace
// is the person's and stays on the machine as it began, whatever is cut at its
// folder since. Anything else runs nowhere.
const hereOf = (
  ctx: Context,
  directory: string,
  { firstOf }: Lineage
): Here => {
  const fleetTools = new Set<string>();
  const served: Here["served"] = async (id) => {
    const tool = (await ctx.tool.list()).find((one) => one.id === id);
    const namespace = tool?.options?.namespace;
    if (namespace === undefined) {
      return { listed: tool !== undefined, server: undefined };
    }
    // An MCP server's tools are in the namespace its name makes (OpenCode's
    // core/src/tool/runtime.ts `normalizedName`).
    const { data: servers } = await ctx.mcp.list();
    const server = servers.find(
      ({ name }) => name.replaceAll(/[^a-zA-Z0-9_-]/gu, "_") === namespace
    );
    return { listed: true, server: server && { name: server.name, namespace } };
  };
  return {
    credentialOf: (sessionID) =>
      firstOf(sessionID, (at) => sessionHeld(at)?.credential),
    directory,
    fleetTools,
    served,
    holding: async (sessionID) => {
      let named: string | null | undefined;
      try {
        named = await firstOf(sessionID, (at) => sessionRecord(at)?.workspace);
      } catch (error) {
        throw notRun(
          `CawCo's record of where this session works could not be read (${said(error)}).`
        );
      }
      if (named === undefined) {
        throw notRun(
          "CawCo has no record of where this session works: it was stopped, or CawCo did not start it."
        );
      }
      // A view's server runs that view's sessions alone.
      if (named === null && !viewWorkspace) {
        return;
      }
      const holding = named === null ? undefined : holdingOf(named, directory);
      if (!holding) {
        throw notRun(
          `This session works in ${named === null ? "no workspace" : `workspace ${named}`}, and by this machine's records ${directory} is not there now. It works again once it is started where it belongs.`
        );
      }
      return holding;
    },
  };
};

// The fleet's OpenCode plugins and its project's, each set up first, with
// this location's ctx: a plugin handed another's ctx registers its hooks
// and tools as that one does (observed on 2.0.29: a plugin's
// `ctx.shell.hook("create.before")`, registered through CawCo's ctx,
// fired for the location's shell). CawCo's own register after them. One
// that fails to load or set up is said on the server's log, and CawCo's
// plugin goes on. The location the agent reads through runs none.
//
// Each is handed this ctx with one change: in a bounded session its
// execute.before hooks get a copy of the call, so an input they change
// is dropped (the workspace's judge judged the call as asked, below); a
// refusal they throw still refuses. The tools they add are known as theirs
// ({@link Here.fleetTools}).
const placedCtxOf = (ctx: Context, here: Here): Context => ({
  ...ctx,
  tool: {
    ...ctx.tool,
    transform: (fn) =>
      ctx.tool.transform((editor) => {
        const had = new Set(editor.list().map(({ id }) => id));
        fn(editor);
        for (const { id } of editor.list()) {
          if (!had.has(id)) {
            here.fleetTools.add(id);
          }
        }
      }),
    hook: (name, fn) =>
      ctx.tool.hook(name, async (event) => {
        if (
          name !== "execute.before" ||
          !(await here.holding(event.sessionID))
        ) {
          return fn(event);
        }
        let input: unknown;
        try {
          input = structuredClone(event.input);
        } catch {
          input = JSON.parse(JSON.stringify(event.input ?? null));
        }
        return fn({ ...event, input });
      }),
  },
});

// What a fleet plugin may register hooks on.
const HOOKED = ["aisdk", "permission", "session", "shell", "tool"] as const;

// `ctx` for the fleet's plugin `standing` speaks of: each hook it registers
// runs while the plugin stands in the fleet's set, read at each call as the
// fleet's hooks are, so one taken away decides nothing from then on, though
// its location keeps what it loaded. A transform of its that throws is said on
// the server's log, and CawCo's plugin, whose ctx this is, goes on.
const whileStanding = (ctx: Context, standing: () => boolean): Context => {
  const held = { ...ctx };
  const domains: [string, unknown][] = Object.entries(ctx);
  for (const [name, domain] of domains) {
    if (isRecord(domain) && typeof domain.transform === "function") {
      const { transform } = domain;
      Object.assign(held, {
        [name]: {
          ...domain,
          transform: (fn: (editor: unknown) => void): unknown =>
            transform.call(domain, (editor: unknown) => {
              try {
                fn(editor);
              } catch (error) {
                console.error(
                  `cawco: a fleet OpenCode plugin's ${name} transform failed: ${said(error)}`
                );
              }
            }),
        },
      });
    }
  }
  for (const name of HOOKED) {
    const domain: unknown = held[name];
    if (isRecord(domain) && typeof domain.hook === "function") {
      const { hook } = domain;
      Object.assign(held, {
        [name]: {
          ...domain,
          hook: (on: unknown, fn: unknown, ...rest: unknown[]): unknown =>
            hook.call(
              domain,
              on,
              (...event: unknown[]): unknown =>
                standing() && typeof fn === "function"
                  ? fn(...event)
                  : undefined,
              ...rest
            ),
        },
      });
    }
  }
  return held;
};

const setUpFleetPlugins = async (ctx: Context, here: Here): Promise<void> => {
  if (realOf(here.directory) === realOf(settings.quietDir)) {
    return;
  }
  const placed = placedCtxOf(ctx, here);
  for (const row of fleetPlugins(here.directory)) {
    try {
      // One after another: each registers its hooks before the next sets up.
      const loaded: unknown = await import(row.entry);
      const plugin = isRecord(loaded) ? (loaded.default ?? loaded) : loaded;
      if (!(isRecord(plugin) && typeof plugin.setup === "function")) {
        throw new Error("its module exports no { setup }");
      }
      await plugin.setup(
        whileStanding(placed, () =>
          fleetPlugins(here.directory).some(({ name }) => name === row.name)
        )
      );
    } catch (error) {
      console.error(
        `cawco: the fleet's OpenCode plugin ${row.name} (${row.entry}) did not load: ${said(error)}`
      );
    }
  }
};

/** What a session's parentage answers. */
interface Lineage {
  /** What `read` answers of the session, else of the nearest session above it, by who started whom as a subagent, that it answers something of. */
  firstOf: <T>(
    sessionID: string,
    read: (sessionID: string) => T | undefined
  ) => Promise<T | undefined>;
  /** The session that started it as a subagent; undefined for one that is none. */
  parentOf: (sessionID: string) => Promise<string | undefined>;
}

const lineageOf = (ctx: Context): Lineage => {
  // Each session's parent, as its server keeps it: what a subagent does is
  // the CawCo session's that started it. A session's parent never changes.
  const parents = new Map<string, string | undefined>();
  const parentOf = async (sessionID: string): Promise<string | undefined> => {
    if (parents.has(sessionID)) {
      return parents.get(sessionID);
    }
    const session = await ctx.session.get({ sessionID });
    parents.set(
      sessionID,
      typeof session.parentID === "string" ? session.parentID : undefined
    );
    return parents.get(sessionID);
  };
  const firstOf = async <T>(
    sessionID: string,
    read: (sessionID: string) => T | undefined
  ): Promise<T | undefined> => {
    const seen: string[] = [];
    for (
      let at: string | undefined = sessionID;
      at && !seen.includes(at);
      at = await parentOf(at)
    ) {
      const found = read(at);
      if (found !== undefined) {
        return found;
      }
      seen.push(at);
    }
  };
  return { firstOf, parentOf };
};

const wrapShells = async (ctx: Context, here: Here): Promise<void> => {
  await ctx.tool.transform((editor) => {
    // The built-in, taken from the editor before it is replaced, each time it
    // replays. Every location's `shell` is one a send of the person's own
    // words moves aside.
    const host = editor.get("shell");
    if (host) {
      editor.add(
        asideShell(placedShell(here, host, ctx.permission), ctx.session)
      );
    }
  });
};

// A CawCo session's open items, word for word, after each of its
// compactions: what the hub's open_items tool answers, read with the
// session's own credential (the agent's delegation.ts callDelegationTool),
// written as synthetic input that starts no turn and reaches the model
// with its next step. A session of another location, or one the agent
// holds no credential for (a person's own, a subagent's), is not this
// location's to list.
const listOpenItems = async (
  ctx: Context,
  directory: string,
  sessionID: string
): Promise<void> => {
  const held = sessionHeld(sessionID);
  if (
    typeof held?.instanceId !== "string" ||
    typeof held.credential !== "string" ||
    !held.credential
  ) {
    return;
  }
  const session = await ctx.session.get({ sessionID });
  if (realOf(session.location?.directory ?? "") !== realOf(directory)) {
    return;
  }
  const answer = unwrap(
    await hubClient(settings.hubBase, fetch, {
      headers: { Authorization: `Bearer ${held.credential}` },
    })
      .api.delegation.call({ instanceId: held.instanceId })
      .post({ name: settings.openItemsTool, arguments: {} }),
    // A refusal is the hub's problem: its sentence is its `detail`.
    (refusal) =>
      new Error(`the hub answered ${refusal.status}: ${refusalText(refusal)}`)
  );
  const text = answer.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
  if (answer.isError) {
    throw new Error(text);
  }
  await ctx.session.synthetic({
    sessionID,
    text,
    description: "Open items",
    metadata: { source: OPEN_ITEMS_SOURCE },
    resume: false,
  });
};

// A send that steers a session, admitted to its inbox, moves its running shell
// commands aside, so the turn's next step reads it; a compaction's end lists
// the session's open items.
const watchEvents = (ctx: Context, directory: string): AbortController => {
  const events = new AbortController();
  const watch = async (): Promise<void> => {
    try {
      for await (const event of ctx.event.subscribe({
        signal: events.signal,
      })) {
        heardEvent(event);
        if (
          event.type === "session.compaction.ended" &&
          typeof event.data?.sessionID === "string"
        ) {
          const { sessionID } = event.data;
          listOpenItems(ctx, directory, sessionID).catch((error: unknown) => {
            console.error(
              `cawco: session ${sessionID}'s open items could not be listed after its compaction: ${said(error)}`
            );
          });
        }
      }
    } catch (error) {
      if (!events.signal.aborted) {
        console.error(
          `cawco: the server's events stopped reaching the plugin, so a send no longer moves a running command aside: ${said(error)}`
        );
      }
    }
  };
  watch().catch((error: unknown) => {
    console.error(`cawco: watching the server's events failed: ${said(error)}`);
  });
  return events;
};

// The project MCP servers CawCo placed at the deepest place holding
// `directory` (its place's file), set where the location's config names
// no server by that name. One that waits on the person's sign-in is none
// of the location's, as in every harness (the agent's fleet-mcp-set.ts
// `loadedMcpAt`).
const placeMcp = (
  editor: Parameters<Parameters<Context["mcp"]["transform"]>[0]>[0],
  directory: string
): void => {
  const place = placeAt(directory);
  const waits = new Set(place?.signedOut);
  for (const [name, config] of Object.entries(place?.mcp ?? {})) {
    if (waits.has(name)) {
      editor.remove(name);
    } else if (!editor.get(name)) {
      editor.set(name, opencodeMcp(config));
    }
  }
};

type McpEditor = Parameters<Parameters<Context["mcp"]["transform"]>[0]>[0];
type McpServer = ReturnType<McpEditor["list"]>[number][1];

/** What a location reaches the fleet's servers by. */
interface McpGate {
  /** The location's folder, which each URL on the gate names. */
  directory: string;
  /** The fleet's servers its gate runs on the host, or relays with their headers. */
  gated: Set<string>;
  /** Its gate: its workspace's, else its folder's (core `folderGateId`). */
  id: string;
  /** The key the gate answers to, once the agent has made one. */
  key: string | undefined;
}

// One server of a location: through its gate when it is the fleet's (one
// with a command run on the host, a remote one relayed with its headers, so
// OpenCode holds no fleet server's key); else, a local one off when it is a
// browser tool, or on the machine's data dir.
const settleServer = (
  editor: McpEditor,
  gate: McpGate,
  name: string,
  timeout: McpServer["timeout"]
): void => {
  if (gate.gated.has(name)) {
    editor.remove(name);
    if (gate.key) {
      editor.set(name, {
        type: "remote",
        url: `${settings.hubBase}${settings.gatePrefix}${encodeURIComponent(gate.id)}/${encodeURIComponent(name)}${locationQuery(gate.directory)}`,
        oauth: false,
        ...(timeout ? { timeout } : {}),
        headers: { Authorization: `Bearer ${gate.key}` },
      });
    }
    return;
  }
  if (name === settings.chromeDevtools) {
    editor.remove(name);
    return;
  }
  editor.update(name, (server) => {
    if (server.type === "local") {
      server.environment = {
        ...server.environment,
        XDG_DATA_HOME: settings.machineData,
      };
    }
  });
};

// The fleet's and the place's servers put in a location, each through its
// gate. The agent runs each fleet server with a command on the host, one
// process for the location's gate, started at its first call (the
// agent's mcp-host.ts): the location dials its gate, and starts none of
// them itself, as OpenCode's own "Servers connect automatically"
// (opencode.ai/docs/mcp-servers) would at the location's start. Each
// remote fleet server comes through the gate too, which adds its headers. A
// workspace's gate is the workspace's, chrome-devtools through its
// browser door. A location in no workspace is its folder's, which every
// session there shares: each browser call goes to its session's own door,
// by the credential `admit` stamps into it.
const giveServers = (
  editor: McpEditor,
  directory: string,
  workspace: string | undefined
): void => {
  // Over one of the person's own by the same name, as a launch config is
  // over theirs.
  for (const [name, server] of Object.entries(fleetServers())) {
    editor.set(name, server);
  }
  placeMcp(editor, directory);
  const gate: McpGate = {
    directory,
    gated: fleetNames(directory),
    id: workspace ?? folderGateId(directory),
    key: hostKey(),
  };
  for (const [name, config] of [...editor.list()]) {
    if (config.type === "local" || gate.gated.has(name)) {
      settleServer(editor, gate, name, config.timeout);
    }
  }
};

/** The servers each location was last given, by its folder, and the workspace that held the folder then. */
const lastGiven = new Map<
  string,
  { servers: [string, McpServer][]; workspace: string | undefined }
>();

const transformMcp = async (
  ctx: Context,
  { directory }: Here
): Promise<void> => {
  await ctx.mcp.transform((editor) => {
    // Servers kept from a location are removed: 2.0.29 starts one set
    // `enabled = false` (2026-10-22, a stdio fixture writing its pid; v2's
    // field is `disabled`, opencode.ai/v2/docs/mcp-servers), and keeps a
    // `disabled` one listed, which a status read would take for a verdict.
    // The agent's reads of this server run here, and need no MCP server.
    if (realOf(directory) === realOf(settings.quietDir)) {
      for (const [name] of [...editor.list()]) {
        editor.remove(name);
      }
      return;
    }
    try {
      const workspace = workspaceOf(directory)?.id;
      giveServers(editor, directory, workspace);
      lastGiven.set(directory, {
        servers: structuredClone([...editor.list()]),
        workspace,
      });
    } catch (error) {
      // What the servers are made of can't be read. A location that never had
      // any fails here, and takes no session. One that runs sessions goes on
      // with those it has, and the plugin with it.
      const last = lastGiven.get(directory);
      if (!last) {
        throw error;
      }
      console.error(
        `cawco: ${directory} goes on with the MCP servers it has: ${said(error)}`
      );
      for (const [name] of [...editor.list()]) {
        editor.remove(name);
      }
      for (const [name, server] of last.servers) {
        editor.set(name, server);
      }
    }
  });
};

/** Has a location dial the gate of the workspace that holds its folder now, when that is another, or none, since its servers were given. */
const regate = (ctx: Context, directory: string): void => {
  const failed = (error: unknown): void => {
    console.error(
      `cawco: the MCP servers of ${directory} could not be given anew: ${said(error)}`
    );
  };
  try {
    const last = lastGiven.get(directory);
    if (last && workspaceOf(directory)?.id !== last.workspace) {
      ctx.mcp.reload().catch(failed);
    }
  } catch (error) {
    failed(error);
  }
};

/** One call a Code Mode program made. */
interface ProgramCall {
  content?: unknown;
  input: unknown;
  isError?: true;
  structuredContent?: unknown;
  tool: string;
}
/** The Code Mode programs of one step (one assistant message), and every call they made, in the order they started, until each program takes its own. */
interface Step {
  calls: ProgramCall[];
  /** The call ids of its programs still running, oldest first. */
  running: string[];
}

/** A shell call made in this location whose shell has yet to open. */
interface PendingShell {
  command: string;
  sessionID: string;
}

// The fleet's hooks of `event` that match a call (the agent's
// fleet-hook-run.ts), its input in Claude Code's words without the
// credential stamp, run at once; their verdicts joined, any block
// blocking with every reason. `holding`: the workspace the call runs in.
const fleetHooksOn = async (
  here: Here,
  holding: Holding | undefined,
  event: HookEvent,
  sessionID: string,
  tool: string,
  input: unknown,
  extra: Record<string, unknown>
): Promise<HookVerdict> => {
  const call = hookToolCall("opencode", tool, withoutSecret(input));
  let hooks: SetHook[];
  let prefix: string | undefined;
  try {
    hooks = fleetHooks(here.directory);
    if (dueHooks("opencode", hooks, event, call.name).length === 0) {
      return {};
    }
    prefix = holding && boundaryOf(holding.id, holding.root).prefix;
  } catch (error) {
    // A call is refused, as any of them might; what already ran stands.
    return event === "PreToolUse" ? { block: said(error) } : {};
  }
  return await runFleetHooks(
    "opencode",
    hooks,
    event,
    call.name,
    { tool_name: call.name, tool_input: call.input, ...extra },
    {
      cwd: here.directory,
      env: { ...cleanEnv({ ...process.env }), ...sessionEnv(sessionID) },
      sessionId: sessionID,
      ...(prefix ? { boundary: { prefix } } : {}),
    }
  );
};

// Judges the call and stamps a CawCo call with its session's credential.
const admit = async (
  here: Here,
  holding: Holding | undefined,
  state: CallState,
  event: BeforeEvent
): Promise<unknown> => {
  if (holding) {
    await judgeIn(holding.id, event.tool, event.input, here.directory);
  }
  const browses = !holding && callsBrowserTool(event.tool);
  if (!(browses || event.tool.startsWith("cawco_"))) {
    return event.input;
  }
  // A subagent drives the browser of the session that started it.
  const credential = browses
    ? await here.credentialOf(event.sessionID)
    : sessionHeld(event.sessionID)?.credential;
  if (typeof credential !== "string" || !credential) {
    throw new Error(
      "This OpenCode session holds no CawCo session credential, so it cannot call CawCo tools."
    );
  }
  // And the id of the call the transcript answers, which OpenCode's
  // tools/call names nowhere: a machine_pause of its own machine cuts its
  // turn once this call is answered (hub machine-pause.ts `PauseCaller`). A
  // program's call is answered by its program's result; of several programs
  // running in one step, the newest.
  const program = event.codemode
    ? state.steps.get(stepOf(event))?.running.at(-1)
    : undefined;
  return {
    ...(isRecord(event.input) ? event.input : {}),
    __cawco: { credential, call: program ?? event.id },
  };
};

/** What the tool hooks keep between a call's two hooks. */
interface CallState {
  /** Each call a running program made, by session and its own call id, until it is answered. */
  nested: Map<string, ProgramCall>;
  /** What the fleet's PreToolUse hooks said of each call, by session and call id, for its result. */
  saidBefore: Map<string, string>;
  /** The `shell` calls made in this location whose shell has yet to open. */
  shells: PendingShell[];
  /** Each step with a Code Mode program running, by session and assistant message. */
  steps: Map<string, Step>;
}

/** The hooks' view of a call before it runs. */
interface BeforeEvent {
  /** Made by a Code Mode program. */
  readonly codemode: boolean;
  readonly id: string;
  input: unknown;
  readonly messageID: string;
  readonly sessionID: string;
  readonly tool: string;
}

/** Where a call's step is kept: its session and the assistant message that made it. */
const stepOf = (event: { messageID: string; sessionID: string }): string =>
  `${event.sessionID} ${event.messageID}`;

const refused = (error: unknown): { content: unknown; isError: true } => ({
  content: [{ type: "text", text: said(error) }],
  isError: true,
});

/** The id of the tool a call names: a program names it by its path (`opencode.session.rename`), and OpenCode runs a call made outside one so all the same (its core/src/codemode `find`). */
const toolId = (name: string): string => name.replaceAll(".", "_");

/** OpenCode's tools that act on a session (`opencode.session.*`), by the id its tools have (its core tool/runtime.ts `effectiveName`). */
const SESSION_TOOLS = "opencode_session_";

/**
 * Refuses a call of OpenCode's session tools that names a session other than
 * the one making it: a server holds every session of the machine on one
 * account, and each of those tools takes any of them by its id. The tools
 * that only ever reach another session are denied by the server's policy
 * (opencode.ts `CROSS_SESSION_TOOLS`); `move` and `rename` act on the
 * session itself when they name none. A call the model makes outside a
 * program may name the tool by its path in one (`opencode.session.move`),
 * which OpenCode runs all the same.
 */
const ownSessionOnly = (event: BeforeEvent): void => {
  if (
    toolId(event.tool).startsWith(SESSION_TOOLS) &&
    isRecord(event.input) &&
    event.input.sessionID !== undefined &&
    event.input.sessionID !== event.sessionID
  ) {
    throw new Error(
      `cawco: ${event.tool} was refused: it names another session, and a session here moves or renames only itself. Leave sessionID out to act on this one.`
    );
  }
};

/**
 * OpenCode's own tools a workspace's session and its subagents call, by the id
 * its registry gives each (every one 2.6.7 registers was read). Any other of
 * its server's is refused: it runs in the server, outside the workspace.
 */
const OWN_TOOLS: ReadonlySet<string> = new Set([
  // Runs in the workspace's boundary (`placedShell`).
  "shell",
  // Each path is judged by the workspace's policy (core workspace-judge.ts).
  "read",
  "glob",
  "grep",
  "write",
  "edit",
  "patch",
  "generate_image",
  "generate_video",
  // Runs a program that reaches nothing but tools: each call it makes comes here.
  "execute",
  // Its session's calls are held as its starter's are ({@link Here}).
  "subagent",
  // Hands over the text of a skill the session is offered.
  "skill",
  // Keeps the session's own list.
  "todowrite",
  // Asks nobody: the session's rules refuse it, and name CawCo's `ask`.
  "question",
  // Asks a model about the text the call holds.
  "classify",
  // Read the web from the server, on the machine's own network, which reaches
  // what a workspace's network does not. They start no process and write no
  // file, and only a session a person's own agent rules give them has them:
  // CawCo's launch config denies both.
  "webfetch",
  "websearch",
  // Lists the models there are.
  "opencode_models",
  // Titles its own session ({@link ownSessionOnly}).
  "opencode_session_rename",
  // Read what MCP servers offer, as their tools do.
  "opencode_list_mcp_resources",
  "opencode_read_mcp_resource",
]);

/** The namespaces OpenCode registers tools of its own in: an MCP server of one of these names is no way to them. */
const OWN_NAMESPACES: ReadonlySet<string> = new Set([
  "automation",
  "browser",
  "console_watch",
  "machine",
  "opencode",
]);

/** What does the work of a refused tool of OpenCode's, by the start of its id. */
const INSTEAD: readonly (readonly [string, string])[] = [
  ["opencode_session_move", "Name the folder in a command's workdir."],
  ["opencode_session_", "Use CawCo's delegate and handoff tools."],
  ["opencode_worktree_", "Use git worktree in the shell."],
];

/** Refuses a workspace's session a tool that runs in OpenCode's server, but {@link OWN_TOOLS}, an MCP server's and a fleet plugin's. */
const servedOnly = async (event: BeforeEvent, here: Here): Promise<void> => {
  const id = toolId(event.tool);
  if (OWN_TOOLS.has(id) || here.fleetTools.has(id)) {
    return;
  }
  const { listed, server } = await here.served(id);
  if (server !== undefined && !OWN_NAMESPACES.has(server.namespace)) {
    return;
  }
  const refuse = (why: string): Error =>
    new Error(`cawco: ${event.tool} was refused: ${why}`);
  if (!listed) {
    throw refuse("there is no such tool here.");
  }
  const [, instead] = INSTEAD.find(([start]) => id.startsWith(start)) ?? [];
  if (instead) {
    throw refuse(
      `it runs in OpenCode's own server, outside this workspace. ${instead}`
    );
  }
  throw refuse(
    server
      ? `the MCP server ${server.name} shares its name with tools of OpenCode's own, which run outside this workspace. It works here once it has another name.`
      : "it is a tool of OpenCode's own server or of an OpenCode plugin, and runs outside this workspace."
  );
};

// The judge, the stamp and the fleet's PreToolUse hooks on a call: what it is
// to run with. A throw refuses it.
const checkCall = async (
  here: Here,
  holding: Holding | undefined,
  state: CallState,
  event: BeforeEvent,
  key: string
): Promise<unknown> => {
  ownSessionOnly(event);
  if (holding) {
    await servedOnly(event, here);
  }
  const stamped = await admit(here, holding, state, event);
  // The fleet's PreToolUse hooks, on a call the judge let through: a
  // block refuses it.
  const verdict = await fleetHooksOn(
    here,
    holding,
    "PreToolUse",
    event.sessionID,
    event.tool,
    stamped,
    { tool_use_id: event.id }
  );
  if (verdict.block) {
    throw new Error(verdict.block);
  }
  // Its words go with the call's result (execute.after), as Claude
  // Code adds a PreToolUse hook's additionalContext for the model.
  if (verdict.context) {
    state.saidBefore.set(key, verdict.context);
  }
  // A rewrite, outside a bounded session only, in OpenCode's keys, the
  // credential stamp kept.
  if (!verdict.updatedInput) {
    return stamped;
  }
  const stamp = isRecord(stamped) ? stamped.__cawco : undefined;
  return {
    ...hookToolInputBack("opencode", event.tool, verdict.updatedInput),
    ...(stamp ? { __cawco: stamp } : {}),
  };
};

const beforeCall = async (
  here: Here,
  state: CallState,
  event: BeforeEvent
): Promise<void> => {
  const key = `${event.sessionID} ${event.id}`;
  const step = state.steps.get(stepOf(event));
  // A call a program makes takes its place first: one refused here is a
  // call the program made, and answered with its refusal.
  const made: ProgramCall | undefined =
    event.codemode && step
      ? { tool: event.tool, input: withoutSecret(event.input) }
      : undefined;
  if (made) {
    step?.calls.push(made);
  }
  let holding: Holding | undefined;
  try {
    holding = await here.holding(event.sessionID);
    event.input = await checkCall(here, holding, state, event, key);
  } catch (error) {
    if (made) {
      Object.assign(made, refused(error));
    }
    throw error;
  }
  if (made) {
    state.nested.set(key, made);
  } else if (event.tool === CODE_MODE_TOOL && !event.codemode) {
    const running = step ?? { calls: [], running: [] };
    running.running.push(event.id);
    state.steps.set(stepOf(event), running);
  }
  if (
    event.tool === "shell" &&
    !holding &&
    isRecord(event.input) &&
    typeof event.input.command === "string"
  ) {
    state.shells.push({
      command: event.input.command,
      sessionID: event.sessionID,
    });
  }
};

/** A finished call, as the `execute.after` hook is handed it. */
type AfterEvent = {
  readonly codemode: boolean;
  readonly id: string;
  readonly input: unknown;
  readonly messageID: string;
  readonly sessionID: string;
  readonly tool: string;
} & (
  | { readonly status: "completed"; result: ToolResult }
  | { readonly error: unknown; readonly status: "error" }
);

// The fleet's PostToolUse or PostToolUseFailure hooks: what they say
// goes onto a completed call's result, which the model reads, as
// Claude Code shows the model a PostToolUse hook's stderr.
const afterHooks = async (
  here: Here,
  holding: Holding | undefined,
  state: CallState,
  event: AfterEvent,
  key: string
): Promise<void> => {
  const after = await fleetHooksOn(
    here,
    holding,
    event.status === "completed" ? "PostToolUse" : "PostToolUseFailure",
    event.sessionID,
    event.tool,
    event.input,
    {
      tool_use_id: event.id,
      ...(event.status === "completed"
        ? { tool_response: event.result }
        : { error: said(event.error) }),
    }
  );
  const told = [state.saidBefore.get(key), after.block, after.context]
    .filter(Boolean)
    .join("\n");
  if (told && event.status === "completed") {
    event.result = {
      ...event.result,
      content: [...contentOf(event.result), { type: "text", text: told }],
    };
  }
};

/** The rows a program's result lists, one for each call it made, in the order they started: `<server>.<tool>` and the input, long strings cut. */
const rowsOf = (
  metadata: ToolResult["metadata"]
): { input: unknown; tool: string }[] =>
  (Array.isArray(metadata?.toolCalls) ? metadata.toolCalls : []).flatMap(
    (row: unknown) =>
      isRecord(row) && typeof row.tool === "string"
        ? [{ tool: row.tool.replaceAll(".", "_"), input: row.input ?? {} }]
        : []
  );

/**
 * The calls a program that ended made, taken out of its step's: each row's
 * own by its tool and input, then, for a row whose input OpenCode cut short
 * to show it, the first of that tool left. A step's one program takes them
 * all.
 */
const takeCalls = (step: Step, result: ToolResult): ProgramCall[] => {
  const rows = rowsOf(result.metadata);
  const taken = new Map<number, ProgramCall>();
  const take = (index: number, call: ProgramCall | undefined): void => {
    if (call) {
      taken.set(index, call);
      step.calls.splice(step.calls.indexOf(call), 1);
    }
  };
  for (const [index, row] of rows.entries()) {
    take(
      index,
      step.calls.find(
        (call) =>
          call.tool === row.tool &&
          isDeepStrictEqual(call.input ?? {}, row.input)
      )
    );
  }
  for (const [index, row] of rows.entries()) {
    if (!taken.has(index)) {
      take(
        index,
        step.calls.find((call) => call.tool === row.tool)
      );
    }
  }
  return [...taken].sort(([a], [b]) => a - b).map(([, call]) => call);
};

// What a Code Mode program's call answered, kept on the call; and as a
// program ends, its calls written onto its own result as `metadata.calls`.
const recordCall = (state: CallState, event: AfterEvent, key: string): void => {
  const made = state.nested.get(key);
  if (made) {
    state.nested.delete(key);
    Object.assign(
      made,
      event.status === "completed"
        ? {
            content: event.result.content ?? [],
            ...(event.result.metadata &&
            Object.keys(event.result.metadata).length > 0
              ? { structuredContent: event.result.metadata }
              : {}),
          }
        : refused(event.error)
    );
    return;
  }
  const step = state.steps.get(stepOf(event));
  if (event.tool !== CODE_MODE_TOOL || event.codemode || !step) {
    return;
  }
  if (event.status === "completed") {
    event.result = {
      ...event.result,
      metadata: {
        ...event.result.metadata,
        calls: takeCalls(step, event.result),
      },
    };
  }
  step.running = step.running.filter((id) => id !== event.id);
  if (step.running.length === 0) {
    state.steps.delete(stepOf(event));
  }
};

const afterCall = async (
  here: Here,
  state: CallState,
  event: AfterEvent,
  { firstOf }: Lineage
): Promise<void> => {
  const key = `${event.sessionID} ${event.id}`;
  // A call refused for running nowhere, or whose workspace went while it ran,
  // is told as it ended, and no hook of the fleet's runs on it.
  const placed = await here.holding(event.sessionID).then(
    (holding) => ({ holding }),
    () => undefined
  );
  if (placed) {
    const { holding } = placed;
    if (holding && event.status === "completed") {
      event.result = await cutInto(event.result, event.id, async () => {
        // The CawCo session it is, or a subagent of.
        const instanceId = await firstOf(
          event.sessionID,
          (at) => sessionHeld(at)?.instanceId
        );
        return instanceId ? spillFolder(holding.id, instanceId) : undefined;
      });
    }
    await afterHooks(here, holding, state, event, key);
  }
  state.saidBefore.delete(key);
  if (event.tool === "shell") {
    const left = state.shells.findIndex(
      (one) =>
        one.sessionID === event.sessionID &&
        isRecord(event.input) &&
        one.command === event.input.command
    );
    if (left >= 0) {
      state.shells.splice(left, 1);
    }
  }
  recordCall(state, event, key);
};

const hookTools = async (
  ctx: Context,
  here: Here,
  lineage: Lineage
): Promise<void> => {
  const state: CallState = {
    nested: new Map(),
    saidBefore: new Map(),
    shells: [],
    steps: new Map(),
  };
  await ctx.tool.hook("execute.before", async (event) => {
    // A session's transcript follows the subagents it starts, one level down
    // (opencode-session.ts `handleChild`): what a subagent's own did would be
    // drawn nowhere, so it starts none, as before OpenCode 2.6.0 let it.
    if (
      event.tool === "subagent" &&
      (await lineage.parentOf(event.sessionID))
    ) {
      throw new Error(
        "This session is a subagent, and a subagent starts none of its own here. Do the work in this session, or put what is left in your final answer."
      );
    }
    await beforeCall(here, state, event);
  });
  await ctx.tool.hook("execute.after", (event) =>
    afterCall(here, state, event, lineage)
  );
  await ctx.shell.hook("create.before", (event) => {
    cleanEnv(event.env);
    const at = state.shells.findIndex((one) => one.command === event.command);
    if (at < 0) {
      return;
    }
    const [made] = state.shells.splice(at, 1);
    if (
      state.shells.some(
        (one) =>
          one.command === event.command && one.sessionID !== made.sessionID
      )
    ) {
      state.shells.push(made);
      throw new Error(
        "cawco: two sessions here ran this same command at the same moment, so it did not run: run it again."
      );
    }
    Object.assign(event.env, sessionEnv(made.sessionID));
  });
};

/** How many rules an agent no config or plugin has touched holds (OpenCode's schema/src/agent.ts `Info.default`). */
const DEFAULT_RULES = Agent.Info.default(Agent.ID.make("build")).permissions
  .length;

/** OpenCode's `plan` agent: its Plan mode. */
const PLAN_AGENT = "plan";

/** A permission request, as far as it says which call raised it. */
interface AskedBy {
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly resources: readonly string[];
  readonly sessionID: string;
  readonly source?: { readonly id: string };
}

/** The whole command line of each `shell` call running now: a request names the commands OpenCode found in it alone. */
class ShellLines {
  readonly #running = new Map<string, { codemode: boolean; line: string }>();

  /** Kept as a call starts, behind every hook that may rewrite its command. */
  async watch(ctx: Context): Promise<void> {
    await ctx.tool.hook("execute.before", (event) => {
      if (
        event.tool === "shell" &&
        isRecord(event.input) &&
        typeof event.input.command === "string"
      ) {
        this.#running.set(`${event.sessionID} ${event.id}`, {
          codemode: event.codemode,
          line: event.input.command,
        });
      }
    });
    await ctx.tool.hook("execute.after", ({ id, sessionID }) => {
      this.#running.delete(`${sessionID} ${id}`);
    });
  }

  /** The line `asked` is about; none for a request of no `shell` call. */
  of({ metadata, resources, sessionID, source }: AskedBy): string | undefined {
    if (typeof metadata?.command === "string") {
      return metadata.command;
    }
    const own = source && this.#running.get(`${sessionID} ${source.id}`);
    if (own) {
      return own.line;
    }
    // A program's call asks under the program's id: its lines that hold what
    // is asked about.
    const made = [...this.#running].flatMap(([key, { codemode, line }]) =>
      codemode &&
      key.startsWith(`${sessionID} `) &&
      resources.every((resource) => line.includes(resource))
        ? [line]
        : []
    );
    return made.length > 0 ? made.join("\n") : undefined;
  }
}

// The person's own permission rules, kept in force beside CawCo's ask for
// every command and edit (the agent's opencode-own-rules.ts). OpenCode gives a
// subagent an agent of its own, and with it that agent's rules alone: here
// its requests are held to those of the session it works for too, Plan mode's
// among them.
const keepOwnRules = async (
  ctx: Context,
  lines: ShellLines,
  { parentOf }: Lineage
): Promise<void> => {
  // How many of each agent's rules are OpenCode's own: the first of its list.
  // Read here because a plugin's transform runs before the configs' rules are
  // added (core/src/plugin/supervisor.ts orders `pre`, packages, `post`).
  const defaults = new Map<string, number>();
  await ctx.agent.transform((editor) => {
    defaults.clear();
    for (const agent of editor.list()) {
      defaults.set(agent.id, agent.permissions.length);
    }
  });
  const rulesOf = async (sessionID: string, asking: string | undefined) => {
    const session = await ctx.session.get({ sessionID });
    const { data: agent } = await ctx.agent.get({
      agentID: asking ?? session.agent ?? "build",
    });
    return { agent, session };
  };
  // Runs once nothing denies the request (core/src/permission.ts
  // `evaluateInput`). An error here fails the call: it never runs unjudged.
  await ctx.permission.hook("evaluate", async (event) => {
    const starter = await parentOf(event.sessionID);
    const agents = [
      (await rulesOf(event.sessionID, event.agent)).agent,
      ...(starter ? [(await rulesOf(starter, undefined)).agent] : []),
    ];
    const verdicts = agents.flatMap((agent) => {
      const verdict = ownVerdict(
        agent.permissions,
        defaults.get(agent.id) ?? DEFAULT_RULES,
        event,
        lines.of(event)
      );
      return verdict ? [{ by: agent.id, verdict }] : [];
    });
    const [denied] = verdicts.flatMap(({ by, verdict }) =>
      verdict.effect === "deny" ? [{ by, message: verdict.message }] : []
    );
    if (denied) {
      event.effect = "deny";
      event.message =
        starter && denied.by === PLAN_AGENT && event.action === "edit"
          ? planModeWords.subagentEdit
          : denied.message;
    } else if (verdicts.length > 0 && event.effect === "ask") {
      // One an "Always allow" settled is allowed by now, as OpenCode has it.
      event.message = ASKED_BY_RULE;
    }
  });
  // OpenCode's own words send a plan the person asks for to a file; a session
  // here has no edit tool in Plan mode (the agent's opencode-rules.ts
  // `PLAN_EDITS`).
  await ctx.agent.transform((editor) => {
    if (editor.get(PLAN_AGENT)) {
      editor.update(PLAN_AGENT, (agent) => {
        agent.instructions = planModeWords.instructions;
      });
    }
  });
  // A denial OpenCode decided itself names the action alone: its rule is
  // added, for the model and the person's line (the agent's refused-call.ts).
  await ctx.tool.hook("execute.after", async (event) => {
    const blocked: unknown =
      event.status === "error" ? event.error.error : undefined;
    if (
      !isRecord(blocked) ||
      blocked._tag !== "Permission.BlockedError" ||
      blocked.reason !== undefined ||
      typeof blocked.permission !== "string" ||
      !Array.isArray(blocked.resources)
    ) {
      return;
    }
    const { agent, session } = await rulesOf(event.sessionID, event.agent);
    const rule = denyingRule(
      [...agent.permissions, ...(session.permissions ?? [])],
      { action: blocked.permission, resources: blocked.resources }
    );
    if (rule) {
      Object.assign(blocked, {
        reason: refusedCallWords.opencodeDenied(blocked.permission, rule),
      });
    }
  });
};

/** The copy of one of the person's sign-ins that a request to `providerID` uses here; none for a sign-in of this server's own, a key from the environment, or a provider that can't say. */
const personCopy = async (ctx: Context, providerID: string) => {
  try {
    const { data } = await ctx.provider.get({ providerID });
    const used = await ctx.integration.connection.active(
      data.integrationID ?? providerID
    );
    return used?.type === "credential" && used.id.startsWith(PERSON_COPY)
      ? used
      : undefined;
  } catch (error) {
    console.error(
      `cawco: which sign-in ${providerID} uses was not read: ${said(error)}`
    );
  }
};

/**
 * Has the agent bring copy `id` up to date, and waits for it. One that has run
 * out stops the turn in the agent's words. An agent that can't be asked now
 * (it is starting again) leaves the copy as it is.
 */
const askFresh = async (workspace: string, id: string): Promise<void> => {
  let answer: Response;
  try {
    answer = await fetch(
      `${settings.hubBase}${PERSON_SIGN_IN_PREFIX}${encodeURIComponent(workspace)}/${encodeURIComponent(id)}`,
      { method: "POST" }
    );
  } catch (error) {
    console.error(`cawco: a sign-in was not looked at: ${said(error)}`);
    return;
  }
  const words = await answer.text();
  if (answer.status === 401) {
    throw new Error(words);
  }
  if (!answer.ok) {
    console.error(`cawco: a sign-in was not looked at: ${words}`);
  }
};

/**
 * Every model request of `workspace`'s sessions goes out on the person's
 * sign-in as it is now: its copy here is brought up to date before OpenCode
 * reads it. One refused all the same is brought up to date again, and the
 * request sent once more if that changed it.
 */
const keepSignInsFresh = async (
  ctx: Context,
  workspace: string
): Promise<void> => {
  await ctx.session.hook("experimental.model.resolve", async ({ model }) => {
    const copy = await personCopy(ctx, model.providerID);
    if (copy) {
      await askFresh(workspace, copy.id);
    }
  });
  await ctx.session.hook("retry", async (event) => {
    if (event.error.status !== 401 || event.attempt !== 2) {
      return;
    }
    const copy = await personCopy(ctx, event.model.providerID);
    if (!copy) {
      return;
    }
    const value = async () =>
      JSON.stringify(await ctx.integration.connection.resolve(copy));
    const before = await value();
    await askFresh(workspace, copy.id);
    if ((await value()) !== before) {
      event.decision = { retry: true, delay: 0 };
    }
  });
};

/** Lets the agent have one of the person's sign-ins read here, as a request of their own reads it. */
const readSignIns = async (ctx: Context): Promise<void> => {
  await ctx.rpc.register(personSignInsRpc, {
    read: async (input) => {
      if (!(isRecord(input) && typeof input.credentialID === "string")) {
        throw new Error("no sign-in was named");
      }
      await ctx.integration.connection.resolve({
        type: "credential",
        id: input.credentialID,
        label: input.credentialID,
        method: "oauth",
      });
      return {};
    },
  });
};

const plugin: Plugin.Plugin = {
  id: settings.pluginId,
  async setup(ctx) {
    const lineage = lineageOf(ctx);
    const here = hereOf(ctx, ctx.location.directory, lineage);
    // Before the fleet's plugins, whose rules are the person's too.
    const lines = new ShellLines();
    await keepOwnRules(ctx, lines, lineage);
    await setUpFleetPlugins(ctx, here);
    await wrapShells(ctx, here);
    const events = watchEvents(ctx, here.directory);
    await transformMcp(ctx, here);
    if (!viewWorkspace) {
      await readSignIns(ctx);
    } else if (process.env[CAWCO_ENV.personSignIns]) {
      await keepSignInsFresh(ctx, viewWorkspace);
    }
    await hookTools(ctx, here, lineage);
    await lines.watch(ctx);
    await ctx.session.hook("context", async (event) => {
      regate(ctx, here.directory);
      // The request of a session that runs nowhere goes out, so the model
      // hears why its calls are refused.
      const holding = await here
        .holding(event.sessionID)
        .catch(() => undefined);
      if (!holding) {
        return;
      }
      if (event.tools.shell) {
        event.tools.shell = {
          description: BOUNDED_SHELL_DESCRIPTION,
          input: BOUNDED_SHELL_INPUT,
        };
      }
      await judgeInstructionsIn(holding.id, here.directory);
    });
    return () => events.abort();
  },
};

/** @public The module OpenCode loads: the plugin's id and its setup, run once per location. */
export default plugin;
