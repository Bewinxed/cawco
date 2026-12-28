/**
 * What a session start says: the New session form (its title and Start, the
 * permission modes' names and the mode chip, the Full Send confirmation, a
 * move's Start), which the dashboard renders from here, and what the hub
 * logs of a start it refused (hub server.ts). The app
 * draws none of it, so it is not written into it (scripts/words-swift.ts).
 */

import { andList } from "@cawco/providers/names";
import type { EffortLevel } from "../harness/kinds";
import type { OfferedMode } from "../harness/modes";
import { configurePage } from "./configure";
import { goesOnWords } from "./goes-on";
import { unbroken } from "./unbroken";

/** The mode chip's name, before the mode it names. */
const PERMISSION_MODE = "Permission mode:";

/**
 * A start refused, in the words each reader needs: `refusal`, to whoever
 * starts the session by hand, who may pick otherwise or start it again;
 * `waits`, to the person whose send waits for a session the hub starts by
 * itself (core held-sends.ts), who does neither.
 */
export interface StartRefused {
  refusal: string;
  /** Its harness has yet to list a model for the sign-in it has there: nothing is the person's to fix, and a start asked again once it has goes. */
  unlisted?: true;
  waits: string;
}

/** What a start refused for nothing of the session's own leaves waiting. */
const KEPT = "What it was sent is kept.";

export const spawnWords = {
  /** Opens every line the hub logs of a start it refused. */
  refused: "[hub] refused spawn",
  /** One refused start, in the refusal's own words. */
  refusedLine: (refusal: string) => `${spawnWords.refused}: ${refusal}`,
  /**
   * A start refused because no account is signed in for its harness on the
   * machine (hub account-signin.ts `unsignedHarness`): said before anything
   * about its models, which a harness lists only once it is signed in.
   */
  notSignedIn: (harness: string, machine: string) =>
    `${harness} isn't signed in on ${machine}. Sign in to it in ${configurePage("accounts")}.`,
  /** The same where the folders of the harness's accounts there are away with their disk (agent accounts.ts `accountAway`). */
  accountsAway: (harness: string, machine: string) =>
    `${harness}'s account folder on ${machine} isn't there, as when its disk is away, so nothing starts there. Once it is back, start the session again.`,
  /** "Sign spare in on macbook": `accounts`, any one of which will do; `forWhat`, " for Codex". */
  signIn: (accounts: readonly string[], machine: string, forWhat: string) =>
    `Sign ${accounts.join(" or ")} in${forWhat} on ${machine}`,
  /** The way on of a refusal for want of room, where `accounts` have room and are only signed out there; `forWhat`, " for Codex". No full stop: more may follow. */
  signInWithRoom: (
    accounts: readonly string[],
    machine: string,
    forWhat: string
  ): string =>
    `${spawnWords.signIn(accounts, machine, forWhat)} in ${configurePage("accounts")}`,
  /**
   * A start refused on its machine because the project checkout it runs in
   * has no folder there (agent start-folder.ts): moved or removed by hand, or
   * on a disk that isn't there; never made again empty.
   */
  placeMissing: (path: string) =>
    `The project's folder ${path} is missing, so the session didn't start. ${KEPT} Put the folder back, or change its path in the project's settings, and ${goesOnWords.byItself}.`,
  /** The same for a folder that is no project's: the one a session works in. `code`: the system's, for one it can't read rather than one that is gone. */
  folderGone: (path: string, code?: string) =>
    `The session's folder ${path} ${code ? `can't be read (${code})` : "is missing"}, so the session didn't start. ${KEPT} ${code ? "Once it can be read again," : "Put the folder back and"} ${goesOnWords.byItself}, or continue it in a new session in another folder.`,
  /** The same for a folder that is a disk of its own, which isn't mounted: the empty folder it was mounted on is all that stands there. */
  diskAway: (path: string) =>
    `The disk at ${path} isn't there, and the folder it was in is empty, so the session didn't start. ${KEPT} Connect the disk and ${goesOnWords.byItself}. If the disk is gone for good and you want to work in that folder, put a file in it.`,
  /** The same for a session that works in a workspace whose copy of the files at `path` was cleared once its work was over: nobody can put that back by hand. */
  workspaceFolderGone: (path: string) =>
    `The workspace this session worked in was closed, and its folder ${path} with it, so the session didn't start. ${KEPT} Continue it in a new session in another folder.`,
  /** The same for a workspace whose copy is where it was, on a disk that isn't there or in a folder that can't be opened (`why`, core harness.ts `storeWords`). */
  workspaceAway: (why: string) =>
    `The workspace this session works in can't be read now: ${why}. So the session didn't start. ${KEPT} Once it can be read again, ${goesOnWords.byItself}.`,
  /** The same for a folder of the session's own that CawCo made it (agent own-folders.ts). */
  folderAway: (why: string) =>
    `The folder this session works in can't be read now: ${why}. So the session didn't start. ${KEPT} Once it can be read again, ${goesOnWords.byItself}.`,
  /** A message to a session still running in such a workspace, which was closed under it: that message is not kept. */
  workspaceFolderLost: (path: string) =>
    `The workspace this session works in was closed, and its folder ${path} with it, so it can't go on there. Continue it in a new session in another folder.`,
  /**
   * A start refused on its machine because the session's own folder at
   * `path` retired and the commit it stood on is in neither its repository
   * `root` nor that one's remote (agent own-folders.ts): never started in an
   * empty folder or on another commit.
   */
  folderCommitGone: (
    path: string,
    commit: string,
    root: string,
    carry?: string
  ) =>
    `The session's folder ${path} can't be made again, so it didn't start: its commit ${commit} is no longer in ${root} or its remote. Bring that commit back there, or continue the session in a new one.${carry ? ` What the folder held is safe in ${carry}.` : ""}`,
  /** A session's own folder that went while it was idle, and the repository it would be cut from again deleted since; `kept`: where what CawCo kept of it is ({@link heldWords.keptIn}). */
  folderRepositoryGone: (path: string, root: string, kept: readonly string[]) =>
    `The session's folder ${path} can't be made again, because its repository ${root} is gone. ${KEPT} Put that back there, and ${goesOnWords.byItself}.${kept.length > 0 ? ` What only the folder had is safe: ${andList(kept)}.` : ""}`,
  /** A session's own folder that couldn't be put at its path, since `programs`, named when they are known, keep writing there. */
  folderPathTaken: (path: string, programs: readonly string[]) =>
    `A program keeps writing to ${path}, so the session's folder couldn't be put back there. ${programs.length > 0 ? `End ${andList(programs)}` : "End it"}, then try again.`,
  /** A session's own folder that couldn't be made, or put away, because a disk is full: `disk` where it is mounted, `free` what it has, and `need` what the step had to write, when that is known; or because the person's `quota` there is used up. */
  folderNoRoom: (
    path: string,
    act: "made" | "put away" | "saved",
    disk: string,
    free: string,
    need: string | undefined,
    quota: boolean
  ) =>
    quota
      ? `Your quota on the disk at ${disk} is used up, so the session's folder ${path} couldn't be ${act}. Free up space there, then try again.`
      : `The disk at ${disk} is full, so the session's folder ${path} couldn't be ${act}: it has ${free} free${need ? `, and this needs ${need}` : ""}. Free up space there, then try again.`,
  /** A start that failed because the `disk` a file of it goes on is full, or the person's `quota` there is used up; nothing of the session is at fault, and what it was sent waits for its next start. */
  startNoRoom: (disk: string, quota: boolean) =>
    `${quota ? `Your quota on the disk at ${disk} is used up` : `The disk at ${disk} is full`}, so the session didn't start. What it was sent is kept. Free up space there, then send it a message to start it.`,
  /** A start that failed because CawCo's own `folder` takes no write from it, with the system's `code`. */
  startNotWritable: (folder: string, code: string) =>
    `CawCo can't write to its folder ${folder} (${code}), so the session didn't start. What it was sent is kept. Make that folder writable again, then send it a message to start it.`,
  /** What whoever asked for a start hears when its machine, connected, has said nothing of it for so long: it may be up yet. */
  silent: (machine: string, seconds: number | string) =>
    `${machine} has said nothing of this session's start for ${seconds} s. It may still start: look for it before you start another.`,
  /** A start under way both times its machine's agent ended with nobody asking it to: it is not begun a third time. */
  endedItsAgent: (machine: string) =>
    `CawCo's agent on ${machine} ended twice while starting this session, so it isn't started again. Check that ${machine} has memory free, then start it again.`,
  /**
   * A start refused because its project's starting-set file does not read
   * (hub server.ts `startingSetOf`), to the agent or person who asked: it
   * never starts with everything for a file the hub could not read.
   */
  startingSetUnread: (project: string, file: string, problems: string[]) =>
    `Not started: ${project}'s ${file}, which names the skills and MCP servers its sessions start with, does not read, so the hub cannot tell what this session may load. ${problems.join(" ")} Fix it in the project's folder (or with project_settings' set_starting_set), then start it again.`,
  /**
   * A start refused because its task file's `accounts:` line does not read
   * whole (hub spawns.ts `taskAccounts`), to the agent or person who asked:
   * what of the line reads is not the allow-list it meant, and a list left
   * with none would read as every account. `why` is the reader's sentences,
   * quoted from the line.
   */
  taskAccountsUnread: (path: string, why: string) =>
    `Not started: ${path} has an accounts line that does not read, so the hub cannot tell which accounts this session may run on, and it places it on none. ${why} Fix the line in the task's file, then start it again.`,
  /**
   * A start refused on a model its harness does not list (hub server.ts
   * `modelRefusal`), to the agent or person who asked: the harness by name
   * (`harness`, core `harnessName`), the model ids it does list, and
   * how many more.
   */
  unlistedModel: {
    words: (
      harness: string,
      machine: string,
      model: string,
      listed: readonly string[],
      more: number
    ) =>
      `${harness} on ${machine} does not run ${model}. It lists ${listed.join(", ")}${more > 0 ? `, and ${more} more` : ""}.`,
    /** A model from a provider the harness lists nothing from. */
    noProvider: (
      harness: string,
      machine: string,
      model: string,
      provider: string
    ) =>
      `${harness} on ${machine} has no sign-in or key for ${provider}, so it cannot run ${model}.`,
    /** The harness there has read its models and lists none. */
    noneListed: (harness: string, machine: string, model: string) =>
      `${harness} on ${machine} lists no models, so it cannot run ${model}.`,
    /**
     * The harness there has not listed its models yet (a fresh install, a
     * read that failed: `why`, the machine's words), so a model can't be
     * judged and nothing starts on one. They are read again on their own
     * (agent daemon.ts `rereadUnlisted`; hub accounts.ts).
     */
    unread: (
      harness: string,
      machine: string,
      model: string,
      why: string | undefined
    ) =>
      `${harness} on ${machine} hasn't listed its models yet, so nothing starts on ${model} there.${why ? ` ${why}` : ""} CawCo keeps reading them; start it again in a few minutes.`,
    /** Added when the model asked for is a harness's name. */
    harnessNamed: (model: string) =>
      `${model} is a harness, not a model. Choose it as the harness.`,
  },
  /**
   * A start that picks no model (none, or `default`), as the hub names its
   * model before anything spawns (hub start-models.ts): the harness's own
   * default when an account can take it, else the next model the harness
   * lists that one can. With none, the start is refused in these words: the
   * harness, each account and why it can't take the start, and what would
   * let it.
   */
  /** Why a start goes on no account (hub spawns.ts `placedNew`, `placedStart`). */
  placedNone: {
    model: (model: string, machine: string, harness: string) =>
      `${model} is no account's model on ${machine}: it runs from the machine's own ${harness} store.`,
    homeLogin: (machine: string) =>
      `it runs on ${machine}'s own Claude login until that login moves into CawCo.`,
  },
  startModel: {
    /** Why one account can't take the start now, after its name and "is". */
    signedOut: (machine: string) => `signed out on ${machine}`,
    notAllowed: (by: "project" | "task") =>
      `left out by the ${by}'s account list`,
    benched: "benched",
    /** Its provider refused it for want of credit: "out of credit for opencode since 23:41". */
    outOfCredit: (provider: string, since: string) =>
      `out of credit for ${provider} since ${since}`,
    /**
     * An account's row in Configure › Accounts while a provider has refused
     * it for want of credit, above its Check again, which acknowledges a
     * top-up.
     */
    creditProblem: (provider: string, since: string) =>
      `Out of credit for ${provider} since ${since}. A model CawCo picks keeps off it until a turn on ${provider} is answered; top it up, then press Check again.`,
    /**
     * Its provider refused the account the use of a model: "opencode/claude-fable-5
     * is not enabled for team@acme.dev since 23:41". A whole reason, its own
     * subject the model.
     */
    notEnabled: (model: string, account: string, since: string) =>
      `${model} is not enabled for ${account} since ${since}`,
    /** The same, in placement's note of the accounts a start kept off. */
    notEnabledNote: (model: string, account: string) =>
      `${model} is not enabled for ${account}`,
    /**
     * An account's row in Configure › Accounts while a provider refuses it
     * a model (`refused`, as {@link notEnabled} says it), above its Check
     * again, which acknowledges the model was enabled.
     */
    accessProblem: (refused: string, model: string) =>
      `${refused}. A model CawCo picks passes it over on this account until a turn on ${model} is answered; enable it with its provider, then press Check again.`,
    /** When a mark began: its clock time today, else its day and time ("2 Oct 23:41"). */
    since: (day: string | null, clock: string) =>
      day ? `${day} ${clock}` : clock,
    /** `window` names the window whose floor it is ("5-hour", "weekly"); both floors are percents of different windows. */
    pastReserve: (percent: number, window?: string) =>
      `past its ${percent}% ${window ? `${window} ` : ""}reserve`,
    atLimit: "at its limit",
    /** At its limit, with its extra usage off for `reason` (Claude Code's words: "out of credits"). */
    noCredit: (reason: string) =>
      `at its limit, with its extra usage off (${reason})`,
    /** A moment ahead: "in 5d 19h (19:30)". */
    at: (span: string, clock: string) => `in ${span} (${clock})`,
    /** When it takes sessions again: "back in 5d 19h (19:30)". */
    back: (at: string) => `back ${at}`,
    /** One account and why: "you@example.com is benched, back in 5d 19h (19:30)". */
    account: (name: string, why: string, back: string | null) =>
      `${name} is ${why}${back ? `, ${back}` : ""}`,
    /** One provider's accounts: "ChatGPT: you@example.com is benched, back in 5d 19h (19:30)." */
    provider: (provider: string, accounts: readonly string[]) =>
      `${provider}: ${accounts.join("; ")}.`,
    /**
     * The models it lists that run on no CawCo account: its own default
     * (`own`) when that is one, and how many `more`. Only a pick starts one,
     * from the machine's own store.
     */
    unaccounted: (own: string | null, more: number) => {
      const others = `${more} ${more === 1 ? "model" : "models"}`;
      if (own === null) {
        return `${others} it lists ${more === 1 ? "runs" : "run"} on no CawCo account, so only a pick starts ${more === 1 ? "it" : "one"}.`;
      }
      return more === 0
        ? `Its own default, ${own}, runs on no CawCo account, so only a pick starts it.`
        : `Its own default, ${own}, and ${more} more ${more === 1 ? "model" : "models"} run on no CawCo account, so only a pick starts one.`;
    },
    /** No model the harness lists there can start now. `first`: when the soonest account is back ("in 5d 19h (19:30)"). */
    refused: (
      harness: string,
      machine: string,
      reasons: readonly string[],
      first: string | null,
      /** {@link signInWithRoom}'s way on, said before the reasons; null when no signed-out account has room. */
      signIn: string | null
    ): StartRefused => {
      const again = first ? `, or start it again ${first}` : "";
      return {
        refusal: [
          `No ${harness} model on ${machine} can start now: none was picked, and no account can take one it lists.`,
          ...(signIn ? [`${signIn}${again}.`] : []),
          ...reasons,
          signIn
            ? "Nothing was started."
            : `Pick a model, sign in another account or top one up in ${configurePage("accounts")}${again}. Nothing was started.`,
        ].join(" "),
        waits: [
          `No account can take a ${harness} model on ${machine} now.`,
          ...(signIn
            ? [`${signIn}.`, ...reasons]
            : [
                ...reasons,
                `Sign in another account or top one up in ${configurePage("accounts")}.`,
              ]),
        ].join(" "),
      };
    },
    /** The harness there has not listed its models yet (`why`, the machine's words), so none can be named. */
    unread: (
      harness: string,
      machine: string,
      why: string | undefined
    ): StartRefused => {
      const said = why ? ` ${why}` : "";
      return {
        refusal: `${harness} on ${machine} hasn't listed its models yet, so a start that picks none has none to run.${said} CawCo keeps reading them; start it again in a few minutes. Nothing was started.`,
        waits: `${harness} on ${machine} hasn't listed its models yet.${said}`,
        unlisted: true,
      };
    },
    /** The harness is signed in there and its last report lists no models: it reports again a moment after a sign-in. */
    noneYet: (harness: string, machine: string): StartRefused => ({
      refusal: `${harness} on ${machine} is signed in, but lists no models yet, so a start that picks none has none to run. Start it again in a moment, or sign in another account in ${configurePage("accounts")}. Nothing was started.`,
      waits: `${harness} on ${machine} is signed in, but lists no models yet.`,
      unlisted: true,
    }),
    /** The harness there lists no models, names no default of its own, and nobody is known to be signed in to it. */
    noneListed: (harness: string, machine: string): StartRefused => {
      const signIn = `Sign an account in to it in ${configurePage("accounts")}.`;
      return {
        refusal: `${harness} on ${machine} lists no models, so a start that picks none has none to run. ${signIn} Nothing was started.`,
        waits: `${harness} on ${machine} lists no models. ${signIn}`,
      };
    },
    /**
     * A session that stays on its account (`account`), whose start picked
     * no model, where a provider refused the account every model of it the
     * harness lists: for want of credit, or a model not enabled for it
     * (`reasons`, each a whole reason: "team@acme.dev is out of credit for
     * opencode since 23:41", {@link notEnabled}).
     */
    heldRefused: (
      session: string,
      account: string,
      reasons: readonly string[],
      harness: string,
      machine: string
    ) =>
      `${session} runs on ${account}, and its provider refused it every model ${harness} on ${machine} lists for it: ${reasons.join("; ")}. Pick a model for it, or top the account up or enable the model, then press Check again in ${configurePage("accounts")}. Nothing was started.`,
    /**
     * A session that stays on its account (`account`), whose start picked
     * no model, where the harness lists none that account runs.
     */
    heldUnlisted: (
      session: string,
      account: string,
      harness: string,
      machine: string
    ) =>
      `${session} runs on ${account}, and ${harness} on ${machine} lists no model that account runs. Pick a model for it, then start it again. Nothing was started.`,
    /**
     * A launch that reached a machine naming no model, refused there before
     * its harness starts (agent session.ts): the hub names every launch's
     * model, and a harness never runs on a default of its own.
     */
    unnamedAtMachine:
      "This launch names no model, and a harness here never picks its own: the hub names every launch's model. Nothing was started.",
    /** The hub's line as it names the model a start picked none of. */
    namedLine: (instanceId: string, model: string, why: string) =>
      `[hub] ${instanceId} starts on ${model}: ${why}`,
    /** Why that model, in the line: the harness's own default, or the first after it an account can take. */
    ownDefault: "its harness's own default",
    nextListed: (own: string | null) =>
      own
        ? `the first model its harness lists that an account can take, since no account can take its own default ${own}`
        : "the first model its harness lists that an account can take",
    /**
     * A refused first turn on a model the hub chose goes on to its next pick
     * (hub start-model-moves.ts): the session's line where it moves, and
     * the hub's log of it. `refused`, the provider's refusal as a whole
     * reason ("opencode/claude-fable-5 is not enabled for go-key since
     * 03:12").
     */
    nextPick: (refused: string, model: string, account: string) =>
      `${refused}; trying ${model} on ${account}.`,
    /** What the session reads as it goes on there: its last turn's message, which it answers now. */
    carryOn: (model: string) =>
      `Your provider refused the model your last turn ran on, so this session now runs on ${model}. Answer the message that turn was asked.`,
    /** In placement's words for a start, a model and account a refused first turn already ran on. */
    tried: (model: string, account: string) =>
      `${model} on ${account} already refused this session's first turn`,
    /**
     * A refused first turn with no next pick left: each refusal it met
     * (`refused`, as {@link nextPick} takes one), then why no other model
     * runs (`noneLeft`, {@link refused}'s words).
     */
    noPickLeft: (refused: readonly string[], noneLeft: string) =>
      `Its first turn was refused on every model tried: ${refused.join("; ")}. ${noneLeft}`,
  },
  /** Between a session and the account its launch places it on, in the line the hub logs of it. */
  launchesOn: "launches on",
  /** The hub's line as a launch places a Claude session that ran on no account (server.ts `placeForLaunch`). */
  launchesOnLine: (instanceId: string, accountId: string, why: string) =>
    `[hub] ${instanceId} ${spawnWords.launchesOn} ${accountId} (${why}); its row says so once its conversation is there`,
  /** Each permission mode's name (the dashboard's permission-modes.ts says what each does). */
  modes: {
    default: "Ask first",
    plan: "Plan first",
    acceptEdits: "Accept edits",
    auto: "Auto",
    bypassPermissions: "Bypass",
    fullSend: "Full Send",
  } satisfies Record<OfferedMode, string>,
  /** Each mode in one word, beside its mark on New Session's model row. */
  modeWords: {
    default: "Ask",
    plan: "Plan",
    acceptEdits: "Edits",
    auto: "Auto",
    bypassPermissions: "Bypass",
    fullSend: "Full",
  } satisfies Record<OfferedMode, string>,
  /** The model picker's search field, by its accessible name. */
  searchModels: "Search models",
  /** The mode chip while no mode is picked: Start waits on one. */
  unchosenMode: "Choose a mode",
  /** The same, in one word beside its mark on New Session's model row. */
  unchosenModeWord: "Mode",
  /**
   * A start that names no permission mode, refused before anything starts
   * (hub server.ts `settleMode`): the harness and the machine by name.
   */
  /** A start named a permission mode CawCo has no word for at all. */
  modeUnknown: (mode: string) => `"${mode}" is not a permission mode.`,
  /** A harness with no permission modes asked for one (core harness/mode-refusal.ts). */
  modeNone: (harness: string, mode: string) =>
    `${harness} has no permission modes, so no ${harness} session can run in ${mode}.`,
  /** A mode the machine's harness doesn't take (core harness/mode-refusal.ts). */
  modeNotTaken: (
    machine: string,
    harness: string,
    mode: string,
    takes: string
  ) => `${machine}'s ${harness} doesn't take ${mode}. It takes ${takes}.`,
  /** The hub's line as a start asked Auto of a harness without it, which runs it in Bypass (hub launches.ts `modeOf`). */
  autoElsewhereLine: (harness: string, machine: string) =>
    `[hub] ${harness} on ${machine} has no Auto mode; its session starts in Bypass`,
  modeUnchosen: (harness: string, machine: string) =>
    `A permission mode must be chosen for the ${harness} session on ${machine}, and none was. Choose one, then start it again. Nothing was started.`,
  /**
   * Why Start is held, beside it (PRODUCT.md: a control that can't act is
   * disabled with the reason stated), for what nothing else on the form says.
   */
  held: {
    machine: "Choose a machine",
    mode: "Choose a permission mode",
    /** No account can take the model `picked`, or, with none picked, one of the harness's own choosing. */
    model: (picked: boolean) =>
      picked ? "Choose another model" : "Choose a model",
    repo: "Choose a repository or paste its URL",
    uploading: "Waiting for your file to upload",
  },
  /** The mode chip's accessible name: "Permission mode: Ask first". */
  permissionModeHead: PERMISSION_MODE,
  permissionMode: (mode: string) => `${PERMISSION_MODE} ${mode}`,
  /** The form's title. */
  forkSession: "Fork session",
  continueSession: "Continue session",
  /** Its Start, and a Start that moves the project to the machine first. */
  startSession: "Start session",
  moveAndStart: "Move & start",
  moveIt: "Move it",
  /** A move's approval's no (MoveWait, the hub's parked ask). */
  dontMove: "Don't move",
  /** The prompt's label, and a continuation's. */
  /** The New Session form's prompt field's heading. */
  prompt: "Prompt",
  nextStep: "Next step (optional)",
  /** A continuation's size: what the session holds now, before what it carries. */
  currentContext: "Current context",
  /** The warning while Full Send is the mode picked. */
  fullSendOn: "Full Send is on",
  fullSendCarried: "Full Send is on, from your last start",
  /** The form carried Auto to a harness without it, and so picks Bypass in its place (core modes.ts `modeOn`). */
  autoElsewhere: (harness: string) => `Bypass is on: ${harness} has no Auto`,
  /** The confirmation a switch to Full Send asks first. */
  switchToFullSendTitle: "Switch to Full Send?",
  switchToFullSend: "Switch to Full Send",
  /** The Full Send switch's button while it applies. */
  switching: "Switching…",
  /** The permission picker's accessible name. */
  permissionModes: "Permission mode",

  /** The form's own controls: its head, its footer, its steps. */
  form: {
    back: "Back",
    close: "Close",
    cancel: "Cancel",
    /** Start while its work runs. */
    starting: "Starting…",
    /** Start on a continuation and on a fork. */
    continue: "Continue",
    fork: "Fork",
    startMany: (count: number) => `Start ${count} sessions`,
    /** The link to the Configure page that puts a refusal right: "Open Configure › Accounts". */
    open: (page: string) => `Open ${page}`,
    /** The reading line while a machine is read, and Start while the folder is. */
    reading: "Reading…",
    checkingFolder: "Checking the folder…",
    notUploaded: "A file couldn't upload. Tap it to try again, or remove it.",
    hubUnreachable:
      "No spawn while the hub is unreachable. Reconnect to continue.",
    /** The page's socket is reconnecting, within the grace before the hub is called unreachable. */
    hubReconnecting: "Reconnecting to the hub…",
    /** The page was built for an older wire than the hub's and reads nothing more until it reloads. */
    pageOlder: "CawCo was updated. Reload this page to start sessions.",
    machineOffline: (machine: string) =>
      `${machine} is offline. Pick another machine.`,
    dirUnreadable: (machine: string) =>
      `That directory can't be read on ${machine}. Check the path and try again.`,
    folderMissing: (machines: string) =>
      `Start creates this folder on ${unbroken(machines)}`,
    /** The folder is a project checkout's that has gone (hub launches.ts `placeHolding`): a start there is refused. */
    placeMissing: (machines: string) =>
      `The project's folder is missing on ${machines}. Put it back there, or pick another folder.`,
    enterDirectory: "Choose a folder",
    /** A machine that didn't say what the folder is, at a start's check or its press. */
    folderUnanswered: (machine: string) =>
      `${machine} didn't say whether the folder is there. Try again.`,
    startUnknown: "whether the session started is not known",
    forkUnknown: "whether the fork started is not known",
    forkNeedsMode: "Choose a permission mode for the fork.",
    moveChanged:
      "The move changed before it started. Open it and start it again.",
    /**
     * A session row held for a project move whose record does not read
     * (hub moves.ts `resume`): the move goes no further and its session
     * never starts. Its error's words, on the row.
     */
    moveUnread:
      "Its project move doesn't read from its record, so the move stopped here and this session never starts. Remove it to clear it.",
    /** A move's reading: what Move & start does first, to the project or (several) the folder it takes. */
    moveReading: (what: string, machine: string, work: string, size: string) =>
      `${what} isn't on ${machine} yet. ${spawnWords.moveAndStart} clones it there first${work}${size}.`,
    /** The choice of which of the project's folders a move takes, when it has several. */
    moveFrom: "Move from",
    /** One folder of the Move from choice. */
    moveFromFolder: (folder: string, machine: string) =>
      `${folder} on ${machine}`,
    moveWork: (machine: string) => `, with your uncommitted work on ${machine}`,
    /** A continuation's project, named rather than picked. */
    startsIn: (project: string) => `Starts in ${project}`,
    startsInWhy: (project: string) =>
      `The new session starts in ${project}, the project of the session it continues`,
    /** What a continuation opens on, and its sizing while it is read. */
    opensOn: "What the new session opens on",
    fromSummary: "From a summary",
    fromAsks: "From my asks",
    readingContext: "Reading the session's context…",
    yourMessages: (count: number) =>
      `your ${count} message${count === 1 ? "" : "s"}`,
    toSummarise: "to summarise",
    summariseWith: "Summarise with",
    continueOn: "Continue on",
    model: "Model",
    /** The @ and / menu's kinds. */
    kinds: {
      machine: "Machine",
      project: "Project",
      skill: "Skill",
      command: "Command",
    },
    insert: "Insert",
    noMatches: "No matches",
    /** The prompt's placeholder, and its keys beside it. */
    promptPlaceholder: "What should the agent do first?",
    promptKeys: "@ for a machine or project, / for skills",
  },

  /** The account chip. */
  account: {
    name: "Account",
    chip: (account: string) => `Account: ${account}`,
    auto: "Auto",
    /** An account whose limits are not known, never read or not lately, as placement's reason says it (hub placement.ts). */
    noReading: "limits not read",
    atLimit: "at its limit, back in ",
  },

  /** The effort chip and its scale. */
  effort: {
    name: "Effort",
    chip: (level: string) => `Effort: ${level}`,
    default: "Default",
    none: "No effort",
    noneWhy: "This model has no effort setting",
    notExposed: "Effort n/a",
    notExposedWhy: (harness: string) => `${harness} doesn't expose effort`,
    /** Each level cut short, beside its mark on New Session's model row. */
    short: {
      low: "Low",
      medium: "Med",
      high: "High",
      xhigh: "Xhigh",
      max: "Max",
    } satisfies Record<EffortLevel, string>,
  },

  /** A fork's fixed lifetime chip. */
  lifetime: {
    ephemeral: "Ephemeral",
  },

  /** A session started without its instructions (core `SpawnPayload.clean`). */
  context: {
    /** The session's own mark, where its other start facts show. */
    mark: "Clean start",
  },

  /** How the session starts, on Start's line before it: two icon switchers, each segment named by its tooltip. */
  options: {
    lifetime: "Lifetime",
    /** Each segment's word, shown while it is picked. */
    persistentName: "Persistent",
    ephemeralName: "Ephemeral",
    withMemoryName: "Memory",
    noMemoryName: "No memory",
    persistent: "Persistent: stays after its task",
    ephemeral: "Ephemeral: ends when its task is done",
    memory: "Memory",
    withMemory: "With memory",
    /** No instruction files, memory, skills or hooks (core `SpawnPayload.clean`). */
    noMemory: "No memory: skips instructions, memory, skills",
  },

  /** The machines chip and its rows. */
  machines: {
    chip: (machines: string) => `Machines: ${machines}`,
    select: "Choose machine",
    count: (count: number) => `${count} machines`,
    offline: "Offline",
    idle: "Idle",
    running: (count: number) => `${count} session${count === 1 ? "" : "s"}`,
    willClone: "will clone",
    willCloneSized: (size: string) => `will clone ${size}`,
    noneCheckedIn: "No machines have checked in",
    noneOnline: "Every machine is offline",
    /** The fleet's one machine is away: nothing to choose, so its way back is said instead. */
    onlyOffline: (machine: string) =>
      `${machine} is offline. Start its agent there.`,
    connect: "Connect a machine…",
  },

  /** The project chip and its new-project fields. */
  project: {
    chip: (project: string) => `Project: ${project}`,
    none: "No project",
    clear: "Clear project",
    name: "Project name",
    path: "Project path",
    pathPlaceholder: "/path/to/project",
    create: "Create",
    creating: "Creating…",
    new: "New project…",
  },

  /** The location chip, its repository picker and its folder browser. */
  location: {
    name: "Location",
    chip: (location: string) => `Location: ${location}`,
    chooseFolder: "Choose folder",
    chooseRepo: "Choose a repository",
    /** The switch between cloning a repository and working in a folder. */
    source: "Location source",
    repository: "Repository",
    folder: "Folder",
    /** The path box's label, by the switch. */
    cloneInto: "Clone into",
    workIn: "Work in",
    directoryPlaceholder: "~/code/project",
    fromProject: "From project",
    override: "Override",
    browse: "Browse",
    close: "Close",
    parentFolder: "Parent folder",
    loadingFolders: "Loading folders…",
    noSubfolders: "No subfolders",
    noFolderMatch: (typed: string) => `No folder starts with “${typed}”`,
    useFolder: "Use this folder",
    useRepository: "Use this repository",
    gitRepository: "git repository",
    listingMissed: "the folder's listing didn't come back",
    /** The repository picker: its search, its owners, its list. */
    search: "Search repositories or paste a git URL",
    owners: "Owner",
    allOwners: "All",
    /** The owner strip's last chip: the owners it has no room for, in a searchable list. */
    moreOwners: (count: number) => `+${count}`,
    moreOwnersLabel: (count: number) =>
      `${count} more ${count === 1 ? "owner" : "owners"}`,
    searchOwners: "Search owners",
    noOwnerMatch: (query: string) => `No owner matches “${query}”`,
    repositories: "Repositories",
    private: "Private",
    loadingRepos: "Reading repositories…",
    reposMissed: "the repositories didn't come back",
    /** The list couldn't be read, whatever the reason: what didn't happen, and the way on. */
    reposUnread: (machine: string) => `Couldn't list ${machine}'s repositories`,
    pasteUrl: "Paste a git URL",
    /** A folder whose listing couldn't be had, and the way back to the last one that listed. */
    folderUnread: (folder: string) => `Couldn't open ${folder}`,
    backTo: (folder: string) => `Back to ${folder}`,
    noMatch: (query: string) =>
      `No repository matches “${query}”. Paste a git URL to clone any other.`,
    noRepos: "No repositories on GitHub yet. Paste a git URL to clone one.",
    noGh: (machine: string) =>
      `gh isn't installed on ${machine}. Paste a git URL, or install gh to list your repositories.`,
    signedOut: (machine: string) =>
      `gh isn't signed in on ${machine}. Run \`gh auth login\` there, or paste a git URL.`,
    oldDaemon: (machine: string) =>
      `CawCo on ${machine} is too old to list repositories. Update it (Configure › Updates), or paste a git URL.`,
    /** A pasted URL's host, before its `owner/name`, where the host is not GitHub. */
    onHost: (host: string) => `${host}/`,
    /** A pasted GitHub URL where the machine's gh sees no repository. */
    notOnGithub: (machine: string) =>
      `GitHub has no repository here that gh can see. Cloning uses ${machine}'s git credentials.`,
    /** What happens once the session starts, under the path box. */
    clones: (repo: string, target: string, machine: string) =>
      `Clones ${repo} into ${target} on ${machine}.`,
    usesClone: (target: string, machine: string) =>
      `Uses the clone already at ${target} on ${machine}.`,
    holdsOther: (target: string, machine: string) =>
      `${target} on ${machine} holds another folder. Clone into another folder.`,
  },

  /** The model picker. */
  model: {
    harness: "Harness",
    notInstalledOn: (machine: string) => `Not installed on ${machine}`,
    /** A harness the machine doesn't have, as the list's illustrated state names it. */
    harnessNotOn: (harness: string, machine: string) =>
      `${harness} isn't on ${machine}`,
    notInstalled: "Not installed",
    search: "Search or paste a model id…",
    clear: "Clear",
    list: (harness: string) => `${harness} models`,
    custom: "Use custom model id",
    enter: "↵ Enter",
    noMatch: (harness: string, query: string) =>
      `No ${harness} models match "${query}"`,
    noneReported: (harness: string) => `No ${harness} models reported yet`,
    /** The list the hub couldn't read, as its illustrated state names it; the why follows. */
    unreadTitle: (harness: string) => `${harness}'s models couldn't be read`,
    /** A model the chosen machine does not run, on its row. */
    notOn: (machine: string) => `Not on ${machine}`,
    /** A model the account the session runs on does not offer, on its row. */
    notOnAccount: (account: string) => `Not on ${account}`,
  },

  /** The rows of starts the form left running (spawn/parked). */
  starting: {
    /** A start that failed, by its prompt's first line; in the form, whose prompt it is, without it. */
    couldntStart: (prompt = "") =>
      prompt ? `Couldn't start “${prompt}”` : "Couldn't start the session",
    /** A continuation that failed, by the session it continues. */
    couldntContinue: (title: string) => `Couldn't continue “${title}”`,
    /** The hub gave no reason for a continuation that failed. */
    noReason: "The hub didn't say why. Start it again.",
    dismiss: "Dismiss",
    reopen: "Reopen",
    /** The form showing a start under way or failed: a new form, that start left as it is. */
    another: "Start another session",
    /** The form showing a failed start: the start and its prompt go. */
    discard: "Discard",
    continuationGone:
      "The continuation isn't on the hub any more, so how it ended isn't known. Check the session it continued, then continue it again if no new session started.",
    reloadedBeforeAsk:
      "The page reloaded before the session was asked for, so nothing started. Start it again.",
    reloadedUnknown:
      "The page reloaded before the hub answered, so whether it started isn't known. Check your sessions, then start it again if it isn't there.",
    reloadedNotListed:
      "The page reloaded before the hub answered, and the session never showed up. Start it again.",
    reloadedPartly: (started: number, asked: number) =>
      `${started} of ${asked} sessions started before the page reloaded. Start the rest again.`,
  },
};
