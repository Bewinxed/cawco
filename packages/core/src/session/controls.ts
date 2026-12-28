/** The control verbs the hub calls on a live session or on its machine for that session, with their answers. */

import type { HarnessKind } from "../harness/kinds";
import type { SessionCustody } from "../protocol";
import type { WorkKept } from "../session-messages";
import type { WindowAsk } from "../transcript-types";
import { controlWords } from "../words/controls";

/**
 * The neutral names the `control` verb understands for a *live session*.
 * Identical to Claude Code's `Query` methods, so the claude adapter passes them
 * through unchanged; the opencode and pi adapters map them onto their own
 * surfaces. The dashboard calls these by name, never the harness's own words.
 */
export const CONTROL_INTERRUPT = "interrupt";
export const CONTROL_WITHDRAW_SEND = "withdrawSend";
export const CONTROL_SET_PERMISSION_MODE = "setPermissionMode";
export const CONTROL_SET_MODEL = "setModel";
/**
 * The one verb here that is not a `Query` method: claude spends it on
 * `applyFlagSettings({ effortLevel })`, where `max` is session-scoped and never
 * written to a settings file — which is the lifetime a mid-session switch
 * wants. Named after the setting, like `setModel`, because that is what the
 * dashboard is asking for.
 */
export const CONTROL_SET_EFFORT = "setEffort";
export const CONTROL_CONTEXT_USAGE = "getContextUsage";
export const CONTROL_SUPPORTED_MODELS = "supportedModels";
export const CONTROL_SUPPORTED_COMMANDS = "supportedCommands";
export const CONTROL_RELOAD_SKILLS = "reloadSkills";
/** Claude Code's plugins read again by a live session, as a fleet sync that moved them asks (hub fleet-sources.ts `refreshSessions`). */
export const CONTROL_RELOAD_PLUGINS = "reloadPlugins";
/** A live Claude Code session initialized again, as a fleet sync that moved its hooks asks (hub fleet-sources.ts `refreshSessions`). */
export const CONTROL_REINITIALIZE = "reinitialize";
export const CONTROL_MCP_STATUS = "mcpServerStatus";
export const CONTROL_MCP_RECONNECT = "reconnectMcpServer";
export const CONTROL_MCP_TOGGLE = "toggleMcpServer";

/**
 * The hub's word on the address a session's process said it took (its
 * session id under its launch's generation): args `[sessionId, generation,
 * acknowledged]`. Taken ahead of every queue (agent session.ts `dispatch`):
 * the launch that said the address waits on it. Instance-scoped.
 */
export const CONTROL_ACKNOWLEDGE_ADDRESS = "acknowledgeSessionAddress";

/** What {@link CONTROL_WITHDRAW_SEND} answers: the send taken back before its turn began, or its turn already begun. */
export type SendWithdrawal = "withdrawn" | "started";

/** What {@link CONTROL_SET_PERMISSION_MODE} answers once the harness is in the mode: the mode, as it was asked. */
export interface PermissionModeSet {
  permissionMode: string;
}

/** What {@link CONTROL_CONTEXT_USAGE} answers, as far as the hub reads it: the tokens the session's context holds. */
export interface ContextUsage {
  /** What fills the window, each part by its name, with its tokens and the colour a screen draws it in. */
  categories: { color: string; name: string; tokens: number }[];
  maxTokens: number;
  percentage: number;
  totalTokens: number;
}

/**
 * What {@link CONTROL_READ_SESSION_CONTEXT} answers: the tokens a stored
 * conversation's last request sent and when they were read, or why none
 * were; nothing from a harness with no context reader.
 */
export type SessionContextRead =
  { readAt: number; tokens: number } | { reason: string };

/** A background task's output, read off the session's process: args `[taskId]`; answers {@link TaskOutput}. */
export const GET_TASK_OUTPUT = "getTaskOutput";

/** What {@link GET_TASK_OUTPUT} answers. */
export interface TaskOutput {
  output?: string;
}

/** A stored conversation deleted by the harness that keeps it: args `[sessionKey, dir?]`. Machine-scoped. */
export const DELETE_SESSION = "deleteSession";

/** What became of one fleet MCP server at the hub. */
export const FLEET_MCP_CHANGE_KINDS = [
  "signed-in",
  "signed-out",
  "config",
  "added",
  "removed",
  "enabled",
  "disabled",
] as const;
export type FleetMcpChangeKind = (typeof FLEET_MCP_CHANGE_KINDS)[number];

export interface FleetMcpChange {
  kind: FleetMcpChangeKind;
  name: string;
}

/**
 * Fleet MCP servers changed at the hub (arg: `FleetMcpChange[]`), sent to
 * every live session on a machine once that machine's fleet sync has written
 * the change to its harness files. The session takes it in place, or is
 * started again on its conversation at its next rest where its harness fixes
 * its servers as it starts ({@link FleetMcpTaken.later}). Answers
 * {@link FleetMcpTakeAnswer}: what each named server reads in the session
 * afterwards. A connect ask is answered from it (hub connect-asks.ts).
 */
export const CONTROL_MCP_FLEET_CHANGED = "fleetMcpChanged";

/** What one fleet MCP change came to in one session. */
export interface FleetMcpTaken {
  error?: string;
  /**
   * The server's tools are in the session's tool list now, or connecting
   * where the harness's tool search waits for them: Claude Code's ToolSearch
   * and pi's `tool_search` and codemode wait on a server still connecting.
   */
  holds: boolean;
  kind: FleetMcpChangeKind;
  /**
   * Its harness takes a server only as a session starts, so the session is
   * started again at its next rest and holds the server from then on: a
   * connect ask is answered once it has.
   */
  later?: true;
  name: string;
  /** The harness's word for it afterwards, `gone`, or why it was kept as it was. */
  status: string;
  tools?: number;
}

/** {@link CONTROL_MCP_FLEET_CHANGED}'s answer, one entry per change. */
export interface FleetMcpTakeAnswer {
  servers: FleetMcpTaken[];
}
/**
 * Every fleet server the session holds failed or not at all, and every one
 * the hub proxies that it holds connected with none of the tools the proxy
 * lists, is taken again (arg: the server names to read, or none for every
 * one). Asked by the machine of a live Claude Code session at
 * its attach and after each fleet sync, unnamed; and by the hub of any
 * session, named, for a connect ask on a server it is signed in to already
 * (hub connect-asks.ts). Answers {@link FleetMcpTakeAnswer}: each named
 * server as the session holds it afterwards, or, unnamed, each it took again.
 */
export const CONTROL_MCP_FLEET_HEAL = "fleetMcpHeal";
/**
 * The machine's own ask of one live Claude Code session, at its attach and
 * after each fleet sync: its flag settings made again from the harness set
 * (the fleet's hooks and Claude Code settings placed at its folder, agent
 * fleet-harness-set.ts), each top-level key that moved applied. Answers
 * `{ applied }`, the keys it applied.
 */
export const CONTROL_FLEET_SETTINGS = "fleetSettings";
/**
 * Puts a session to sleep now if it is at rest: its machine stops everything
 * the session runs (the harness, the MCP servers it started, their browsers)
 * and says so with an `asleep` frame; its conversation stays, and its next
 * message wakes it. The machine does nothing while stopping would lose
 * something (see `SessionSupervisor.sleep` in the agent). No harness answers
 * this one: the machine's supervisor does. Answers
 * `{ asleep: boolean; awake?: string }`, `awake` being what kept it up.
 */
export const CONTROL_SLEEP = "sleep";

/** What {@link CONTROL_SLEEP} answers: whether the session sleeps, and what kept it up when it does not. */
export interface SleepAnswer {
  asleep: boolean;
  awake?: string;
}
/**
 * Machine control: which of the sessions named (arg: instance ids) are not
 * at rest by {@link CONTROL_SLEEP}'s own test, leaving out the hub's
 * keep-alive, which is the hub's to drop. Stops nothing and asks nothing of
 * any session. Answers `Record<instanceId, why>`, one entry for each session
 * that is not at rest; a session the machine does not carry is at rest.
 */
export const CONTROL_RESTLESS = "restless";

/**
 * Instance-scoped: what a session's process holds for later that ending it
 * would lose, and no resume brings back (a background command), answered
 * {@link WorkInFlight}, or null when it holds none or has
 * no process. What a continuation that ends the process waits for (hub
 * continuations.ts `waitStep`). Arg `leaves`: the continuation runs on the
 * same machine, so what can go on without the process does (agent
 * kept-jobs.ts), and only what can't is answered.
 */
export const CONTROL_WORK_IN_FLIGHT = "workInFlight";

/** What {@link CONTROL_WORK_IN_FLIGHT} answers. */
export interface WorkInFlight {
  /** Since when it has run, epoch ms: its oldest background command's start; null when not known. */
  since: number | null;
  /** In the machine's words: `waiting for work in flight to end: 1 command running`. */
  why: string;
}

/**
 * The live-session controls nothing sent after them depends on. A daemon runs
 * each after whatever is already on its way to the session, but nothing waits
 * for it — `reloadSkills` re-reads every skill (0.7 s measured), and a send
 * behind it sat in the daemon, never reaching the harness, for as long as
 * that took. A fleet MCP change or heal connects servers, which takes as
 * long as their servers take to answer.
 */
export const CONTROL_QUERIES: ReadonlySet<string> = new Set([
  CONTROL_CONTEXT_USAGE,
  CONTROL_WORK_IN_FLIGHT,
  CONTROL_SUPPORTED_MODELS,
  CONTROL_SUPPORTED_COMMANDS,
  CONTROL_RELOAD_SKILLS,
  CONTROL_MCP_STATUS,
  CONTROL_MCP_FLEET_CHANGED,
  CONTROL_MCP_FLEET_HEAL,
]);

/**
 * The sessions a machine holds and the ones its daemon attached, read now:
 * no args; answers {@link SessionCustodyRead}. Machine-scoped.
 */
export const SESSION_CUSTODY = "sessionCustody";

/** What {@link SESSION_CUSTODY} answers. */
export interface SessionCustodyRead {
  attached: string[];
  custody: SessionCustody;
}

/**
 * Whether each session of a removed machine's rows is still there: args
 * `[rows, claimed]`; answers one {@link CustodyPresence} per row.
 * Machine-scoped.
 */
export const REMOVED_SESSION_CUSTODY = "removedSessionCustody";

/** One row {@link REMOVED_SESSION_CUSTODY} asks of: its id, its session's, and its folder. */
export interface CustodyRow {
  cwd: string;
  id: string;
  sessionId: string | null;
}

/** One row of {@link REMOVED_SESSION_CUSTODY}'s answer: its session there, gone, or not known (null). */
export interface CustodyPresence {
  id: string;
  present: boolean | null;
}

/** Machine-scoped session-catalog controls, answered by whichever harness owns the id. */
export const CONTROL_LIST_SESSIONS = "listSessions";
export const CONTROL_GET_SESSION_INFO = "getSessionInfo";
export const CONTROL_GET_SESSION_MESSAGES = "getSessionMessages";
/**
 * What a stored session ran with: args `[sessionKey, dir?]`; answers a
 * {@link StoredRun}, empty for a session its harness has no record of.
 */
export const CONTROL_STORED_RUN = "storedRun";
/** A stored conversation's title set by the harness that keeps it: args `[sessionKey, title, dir?]`. Machine-scoped. */
export const CONTROL_RENAME_SESSION = "renameSession";
/** A stored conversation's tag set, or cleared with null, by the harness that keeps it: args `[sessionKey, tag, dir?]`. Machine-scoped. */
export const CONTROL_TAG_SESSION = "tagSession";

/**
 * The folder a catalog control names its conversation's harness store by,
 * whichever convention carried it: new callers send a plain string, while
 * dashboards and pre-rework callers send the SDK's `{ dir }` options
 * object; null or absent names none.
 */
export type CatalogDir = string | { dir?: string } | null;

/** What {@link CONTROL_LIST_SESSIONS} is asked: at most `limit` conversations, those of folder `dir` alone when it names one. */
export interface SessionListAsk {
  dir?: string;
  limit?: number;
}

/** What {@link CONTROL_GET_SESSION_MESSAGES} is asked besides the key: its folder, its last `tail` messages, and every message stored (`whole`) rather than the active chain. */
export interface MessagesAsk {
  dir?: string;
  tail?: number;
  whole?: boolean;
}

/** What {@link CONTROL_READ_TRANSCRIPT_WINDOW} is asked besides the key: its folder, and the window. */
export interface WindowRead {
  dir?: string;
  window: WindowAsk;
}
/**
 * A window of a stored conversation, as it was said: args
 * `[sessionKey, { dir?, window: WindowAsk }]`; answers a `TranscriptWindow`
 * (transcript-types.ts). What the hub builds a transcript from, a window at
 * a time from the newest back, so opening or paging one costs its machine
 * the window and never the file.
 */
export const CONTROL_READ_TRANSCRIPT_WINDOW = "readTranscriptWindow";
export const CONTROL_READ_SESSION_CONTEXT = "readSessionContext";
/**
 * What would be lost with a session's own folder (agent own-folders.ts),
 * read on its machine now by what its removal reads: the commits on its HEAD
 * that no branch or remote of its repository has (`ahead`), and as `dirty`
 * its `git status` entries, the files and folders git ignores that no tool
 * makes again, and whatever else keeps it. The folder goes with a session discarded or deleted only while
 * that is nothing; else it stays. Args `[instanceId]`; answers {@link
 * SpinOffHeld}, or null for a session with no folder of its own.
 * Machine-scoped.
 */
export const CONTROL_SPIN_OFF_HELD = "spinOffHeld";

/** What {@link CONTROL_SPIN_OFF_HELD} answers. */
export interface SpinOffHeld {
  ahead: number;
  /** The folder itself is put away already: `path` is what is kept of it. */
  away?: true;
  dirty: number;
  /** Its reflog alone names commits (a `reset --hard`, an amend): they go to a carry as the folder is deleted, and keep no folder. */
  dropped?: true;
  /** In words: "2 commits on no remote, 3 changed files". */
  holds: string;
  path: string;
  /** What goes on running in it once the session has ended, by name: no work of anyone's, and it keeps the folder until it ends. */
  programs?: string[];
}

/** Full-text search across all transcripts on a machine (daemon-scoped). */
export const CONTROL_SEARCH_TRANSCRIPTS = "searchTranscripts";

/**
 * The hub stopped waiting for a read it asked a machine (its deadline
 * passed, or the person's Find asked something newer): args `[requestId]`,
 * the read's own. The machine stops that read where it runs (agent
 * session.ts `declareRead`: {@link CONTROL_SEARCH_TRANSCRIPTS},
 * {@link CONTROL_TRANSCRIPT_TURNS}, {@link CONTROL_TRANSCRIPT_PLACES},
 * {@link CONTROL_COMMIT_MAKERS} and {@link CONTROL_QUERY_TRANSCRIPTS}),
 * and answers `{ stopped }`, whether it
 * held it. Machine-scoped.
 */
export const CONTROL_ABANDON = "abandon";

/**
 * A conversation's turns as a machine's transcript index holds them
 * (daemon-scoped): args `[TranscriptTurnsQuery]` (core find.ts), answers
 * `TranscriptTurns`.
 */
export const CONTROL_TRANSCRIPT_TURNS = "transcriptTurns";

/**
 * An agent's `find` `sql` or `describe` asked of a machine's transcript
 * index (daemon-scoped): args `[TranscriptLogAsk]` (core find.ts), answers
 * `TranscriptLogAnswer`. An agent from before it answers it has no such
 * function, which the hub names as that machine's line.
 */
export const CONTROL_QUERY_TRANSCRIPTS = "queryTranscripts";

/**
 * Which conversations made these commits, by a machine's transcript index
 * (daemon-scoped): args `[CommitMakersAsk]` (core commit-makers.ts), answers
 * `CommitMakersAnswer`. The hub's one rule for who made a commit asks it (hub
 * commit-makers.ts).
 */
export const CONTROL_COMMIT_MAKERS = "commitMakers";

/**
 * One window of the places in one conversation where the words stand, as a
 * machine's transcript index holds them, and how many there are
 * (daemon-scoped): args `[TranscriptPlacesQuery]` (core find.ts), answers
 * `TranscriptPlaces`. The person's find in that conversation reads it. An
 * agent from before windows answers it has no such function, which the hub
 * says as a machine needing an update.
 */
export const CONTROL_TRANSCRIPT_PLACES = "transcriptPlaceWindow";

/** One session the hub has a machine carry into the store of the account its row is to name (descriptor `accountStore`). */
export interface CarrySessionRequest {
  /** The account it is to run on; null for none (the machine's own Claude Code dir). */
  accountId: string | null;
  /**
   * A person needs the session now, and was told what its move ends: of the
   * work it holds for later, what can't go on without its process ends with
   * it, and the outcome says what ({@link MoveEnded}), for the session to
   * hear once it runs on the new account. The rest runs on, as with
   * {@link needed}. Only with `stop`.
   */
  endLater?: true;
  /** What it runs on. Absent from the register's sweep, which names Claude's alone. */
  harness?: HarnessKind;
  /** Its row, whose process the carry stops first when `stop` is set. */
  instanceId: string;
  /**
   * The session is needed now (its turn was refused, or it was sent
   * something): of the work it holds for later, what can go on without its
   * process does (agent kept-jobs.ts), and only what can't keeps it where it
   * is. Absent, all of it does. Only with `stop`.
   */
  needed?: true;
  sessionId: string;
  /**
   * End the session's process first when it is between turns: what a move
   * to another account does before it relaunches the session there with its
   * conversation. A turn running, an ask parked or a send it has not read
   * keep it (`live`), and the move waits for that turn's end. So does work
   * it holds for later (a background task it started: `live` with `later`),
   * but for what {@link needed} and {@link endLater} say.
   * Without `stop`, a session whose process runs is left where it is.
   */
  stop?: boolean;
}

/** One background task of a session that a move ended with its process. */
export interface EndedTask {
  description: string;
  /** The last of what it printed (at most 8 KiB), when the CLI could read it. */
  output?: string;
  /** Its output was asked for and not read within this many ms (distinct from no output). */
  outputUnread?: { after: number };
  /** Its id in the conversation the session resumes (a tool_use's background task). */
  taskId: string;
  /** Its kind as Claude Code names it: `local_bash`, `monitor`, `local_agent`, … */
  type: string;
}

/**
 * What a move ended with a session's process ({@link CarrySessionRequest.endLater}):
 * Claude Code restores no background task on resume ("Background Bash and
 * monitor tasks aren't", code.claude.com/docs/en/sessions), so the session
 * is told of each once it runs on the new account. A wake it set for later
 * is a wait on a step of its plan, which the hub keeps through any move.
 */
export interface MoveEnded {
  /** The commands that went on instead ({@link WorkKept}), as their machine said them while the process ended; kept beside what ended until the session's next start tells both. */
  kept?: WorkKept;
  tasks: EndedTask[];
}

/** What one {@link CONTROL_CARRY_SESSIONS} request came to on its machine. */
export type CarrySessionOutcome =
  /**
   * Its data is all in the dir the request named; `entries` were moved there
   * now. `ended`: the work its process held for later, ended with it
   * ({@link CarrySessionRequest.endLater}).
   */
  | { state: "carried"; entries: number; ended?: MoveEnded }
  /**
   * Its process runs, so nothing moved; `why`: what keeps it running, in the
   * machine's words. `later`: only work it holds for later (a background
   * task), which goes on or ends as {@link CarrySessionRequest} says.
   */
  | { state: "live"; why: string; later?: true }
  /**
   * Nothing moved. `clash`: another carry of the same conversation was
   * copying it at that moment, which passes; nothing says the target's dir
   * is at fault.
   */
  | { state: "failed"; error: string; clash?: true };

/**
 * Machine control (arg: {@link CarrySessionRequest}[]): carries each Claude
 * session's own data into the dir of the account named (core paths/claude.ts
 * `sessionConfigDir`), nothing left in any other. Answered by the machine's
 * supervisor, which knows which sessions run. Answers
 * `Record<instanceId, CarrySessionOutcome>`. The hub sends it before a row
 * says another account, and changes the row only for `carried`.
 */
export const CONTROL_CARRY_SESSIONS = "carrySessions";

/** One stored Claude conversation, and the account whose dir it is in (null: the machine's own, core paths/claude.ts `claudeHome`). */
export interface StoredConversation {
  accountId: string | null;
  /** The hub has it marked gone (core relaunch.ts `conversation-gone`): asked whether it is there again. */
  gone?: true;
  sessionId: string;
}

/**
 * Which of a machine's Claude conversations have to stay, by what the hub
 * knows of each (hub kept-conversations.ts). One named in none of these is
 * left as it is. The last copy of one goes for the person's delete alone:
 * {@link DELETE_SESSION}, or one made while an older build ran that left
 * something behind (`forgotten`).
 */
export interface KeepConversationsRequest {
  /**
   * Conversations the machine answered `unnamed`, which the hub has no
   * session of any more: theirs went while an older build ran, whose records
   * don't say whether the conversation was deleted with it. The machine
   * settles each by what its files say (agent claude-kept.ts).
   */
  forgotten?: string[];
  /** The person started them, or their work goes on: every file of them stays, past Claude Code's own clean-up. `running`: a process of it may run, which is a use of it. */
  keep: (StoredConversation & { running?: true })[];
  /** Their session's row is gone and their files stay, as the person was told: Claude Code's to clean up again, whole, counting from now. */
  left: StoredConversation[];
  /** Their work is over: Claude Code's to clean up again, whole, by the times their files have. */
  over: StoredConversation[];
  /** `keep` and `over` name every conversation the hub has of the machine. */
  whole?: true;
}

/** What {@link CONTROL_KEEP_CONVERSATIONS} came to. */
export interface ConversationsKept {
  /** Those that could not be kept, or handed back, each with why; the next ask tries them again. One of `left` that is not here is done. */
  failed: { error: string; sessionId: string }[];
  /** Those named `gone` that the machine has. Absent from an agent that doesn't look yet. */
  found?: string[];
  /** How many of `keep` are kept now. */
  kept: number;
  /** Those not named `gone` that the machine has no more: each by a look that could have found it. Absent as `found` is. */
  lost?: string[];
  /** How many of `left` and `over` were let go of now. */
  released: number;
  /** Those something is kept of that a `whole` request did not name. */
  unnamed?: string[];
  /** Of `forgotten`, those whose files don't say whether they were deleted: what is kept of each is on no list, and stays. */
  unsure?: string[];
}

/**
 * Machine control (arg: {@link KeepConversationsRequest}): keeps a second
 * name for each file of the conversations that have to stay, and lets go of
 * the rest (agent claude-kept.ts). Claude Code deletes a transcript nothing
 * wrote to for `cleanupPeriodDays`, in every process on its config dir, the
 * person's own too.
 */
export const CONTROL_KEEP_CONVERSATIONS = "keepConversations";

/**
 * Machine control (args: the harness, the store's folder): the store of
 * conversations that was at that folder is gone for good, as the person says
 * (agent conversation-store.ts `giveUp`). Nothing waits on it any more, and
 * no file is touched.
 */
export const CONTROL_GIVE_UP_STORE = "giveUpStore";

/** A conversation the hub says ran on a machine. */
export interface RanConversation {
  /** The account it ran on; null: none. */
  accountId: string | null;
  harness: HarnessKind;
  sessionId: string;
}

/**
 * Machine control (arg: {@link RanConversation}[]): every conversation the hub
 * has of the machine but Claude Code's, which {@link
 * CONTROL_KEEP_CONVERSATIONS} names, and but those it has marked gone. A store
 * that lacks one at the first of these may be a folder in the place of one
 * whose disk is away, and never says that it is gone (agent
 * conversation-store.ts `nameStores`).
 */
export const CONTROL_NAME_CONVERSATIONS = "nameConversations";

/** What {@link CONTROL_HEARS_OF} is asked: a session whose last start found its harness's conversations unreadable. */
export interface HearsOf {
  /** The account it starts on; null: none. */
  accountId: string | null;
  /** The folder it starts in. */
  cwd: string;
  harness: HarnessKind;
  /** The conversation it goes on; null: it has none yet. */
  sessionId: string | null;
}

/**
 * Machine control (arg: {@link HearsOf}): whether a start of the session would
 * now hear of its conversation, that it is there or that it is gone, or could
 * begin one; false
 * while the store it is in does not read (agent conversation-store.ts
 * `hearsOf`). It starts nothing.
 */
export const CONTROL_HEARS_OF = "hearsOf";

/**
 * The models a harness can run on this machine, each with the context window
 * the harness itself reports for it (`ModelInfo[]`). Machine-scoped: answered
 * without a running session, for the hub to check a model's window before it
 * starts one. Harnesses whose models carry no reported window (claude) do not
 * answer it.
 */
export const CONTROL_MODEL_CATALOG = "modelCatalog";

/**
 * The `/` menu a session of a harness would open with in a folder, asked
 * before any session exists there: args `[cwd, account?, model?]`
 * (`account`, a Claude account's id, says whose config dir it is read in;
 * `model`, the one the session would start on: Claude Code's `/effort`
 * names the efforts its model takes); answers
 * {@link SupportedCommands}. Machine-scoped. It is the answer the session's
 * own {@link CONTROL_SUPPORTED_COMMANDS} gives before its MCP servers have
 * connected: the same harness read in the same folder, so the New Session
 * form and the started session's composer list the same commands. An MCP
 * server's prompts join the session's list once its servers connect.
 */
export const CONTROL_FOLDER_COMMANDS = "folderCommands";

/**
 * What git says changed in a directory, for a continuation's artifact index:
 * `git status --porcelain` and `git log --since=<iso> --name-status` — those
 * two commands, nothing else (`GitChanges`). Machine-scoped.
 */
export const CONTROL_GIT_CHANGES = "gitChanges";

/** A directory's git state as {@link CONTROL_GIT_CHANGES} answers it. */
export type GitChanges =
  | { repo: false }
  | { repo: true; status: string; log: string }
  | {
      /** A git call that ran out or failed any way but "not a git repository" (exit 128): what it was told. */
      repo: "unread";
      command: "status" | "log";
      exitCode: number;
      /** It went a quiet spell with no output and no work, and was stopped (exit 124). */
      quiet?: true;
    };

/**
 * What a session's working folder holds that its base does not, whole, read
 * on its machine now for the session's own pane (its Changes): the files
 * `git diff` names between the base and the working tree, uncommitted
 * changes and untracked files included, each with its own patch. The base is
 * where the folder's branch left the branch it will land on: the merge base
 * of HEAD and the remote's default branch (`origin/HEAD`), else HEAD's
 * upstream, else HEAD itself (only what is not committed). Args `[dir]`;
 * answers {@link FolderPatch}. Machine-scoped.
 */
export const CONTROL_FOLDER_PATCH = "folderPatch";

/** One file {@link CONTROL_FOLDER_PATCH} names. */
export interface FolderChangedFile {
  /** Lines added; null for a binary file. */
  added: number | null;
  /** What the file holds now, as one word: another once its content or its mode changes, the same while it holds the same, whatever its base does. */
  digest: string;
  /** The path it had at the base, where it was renamed. */
  from?: string;
  /** The repository's own word that a tool writes the file (`linguist-generated` in its .gitattributes). */
  generated?: true;
  /** Its part of `git diff`'s patch, its header included. */
  patch: string;
  /** Its path from the repository's root, as it stands now. */
  path: string;
  /** Lines removed; null for a binary file. */
  removed: number | null;
  status: "added" | "modified" | "deleted" | "renamed";
}

/** A working folder's changes as {@link CONTROL_FOLDER_PATCH} answers them. */
export type FolderPatch =
  | { repo: false }
  | {
      repo: true;
      /** The base's commit: what {@link CONTROL_FOLDER_FILE_SIDES} reads a file's before from. */
      base: string;
      /** The ref the base was taken against (`origin/main`), or null where it is HEAD itself. */
      against: string | null;
      /** The files by path. */
      files: FolderChangedFile[];
    }
  | {
      /** The patch is larger than a page holds: the most it may be, in bytes. */
      repo: "large";
      limit: number;
    }
  | {
      /** A git call that ran out or failed any way but "not a git repository": its exit code. */
      repo: "unread";
      exitCode: number;
      quiet?: true;
    };

/**
 * Whether a session's working folder holds anything its base does not
 * ({@link CONTROL_FOLDER_PATCH}'s own base and files), without reading what:
 * args `[dir]`; answers true or false, or null where git could not say.
 * Machine-scoped.
 */
export const CONTROL_FOLDER_CHANGED = "folderChanged";

/**
 * The files a session's working folder changed against its base
 * ({@link CONTROL_FOLDER_PATCH}'s own base and files), by name alone: args
 * `[dir]`; answers {@link FolderFiles}. Machine-scoped.
 */
export const CONTROL_FOLDER_FILES = "folderFiles";

/** A working folder's changed files as {@link CONTROL_FOLDER_FILES} answers them. */
export type FolderFiles =
  | { repo: false }
  | {
      repo: true;
      /** Each changed file's path from the repository's root, untracked ones included. */
      files: string[];
      /** The repository's `origin` url; null for one with none. */
      origin: string | null;
      /** The repository's root on its machine. */
      root: string;
    }
  | {
      /** A git call that ran out or failed any way but "not a git repository": its exit code. */
      repo: "unread";
      exitCode: number;
    };

/**
 * What each of a machine's folders holds of some files (core folder-work.ts `FolderWork`,
 * those files alone): args `[dirs, files]`, the files by their paths from
 * their repository's root; answers a `FolderWorkRead` per folder, in
 * their order. Machine-scoped.
 */
export const CONTROL_FOLDER_WORK = "folderWork";

/**
 * What a session's Changes reads off the hub in one answer: its folder's
 * whole change, and what the person has viewed of it.
 */
export interface SessionChanges {
  change: FolderPatch;
  /**
   * Each file marked viewed, by its path, with the digest it was viewed at
   * ({@link FolderChangedFile}): one whose digest is another now has changed
   * since, and is not viewed.
   */
  viewed: Record<string, string>;
}

/**
 * One changed file's text at the base and in the working tree, for its diff
 * in the session's pane: args `[dir, base, path, from]` (`from` its path at
 * the base where it was renamed, else null); answers {@link FolderFileSides}.
 * Machine-scoped.
 */
export const CONTROL_FOLDER_FILE_SIDES = "folderFileSides";

/** A changed file's two sides as {@link CONTROL_FOLDER_FILE_SIDES} answers them: empty where a side has no file. */
export type FolderFileSides =
  { binary: true } | { binary: false; before: string; after: string };

/**
 * What an agent answers a machine control it has no function for (agent
 * session.ts): an agent from before a control was added says this of it,
 * and the hub reads it as that agent's word that it holds nothing the
 * control asks of ({@link knowsNotControl}).
 */
export const unknownControlWords = (method: string): string =>
  `unknown session function: ${method}`;

/** Whether `error` is a machine's answer that it has no function for control `method` ({@link unknownControlWords}). */
export const knowsNotControl = (error: unknown, method: string): boolean =>
  error instanceof Error && error.message.includes(unknownControlWords(method));

/**
 * Whether `error` is a machine's answer that the arguments `method` came with
 * are not its own, so nothing ran ({@link controlWords} `argumentsRefused`):
 * what an agent from before an argument had a shape says of that shape.
 */
export const refusesArguments = (error: unknown, method: string): boolean =>
  error instanceof Error &&
  error.message.includes(controlWords.notItsArguments(method));
