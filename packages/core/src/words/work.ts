/**
 * A work item's words: what the hub's report and Find say of how it ended.
 */

import { andList } from "@cawco/providers/names";
import { quote } from "@cawco/providers/quote";
import type { DelegateType } from "../delegate-types";
import { unhandled } from "../unhandled";
import { carryWords, type FolderCopy } from "./carry";
import { capitalised } from "./helpers";

/** What the `type` parameter says of one delegate type: its name, what it runs, and its own description. */
export type TypeChoice = Pick<
  DelegateType,
  "name" | "model" | "effort" | "description"
>;

/** The full stop a reason ends with, dropped where it stands in brackets. */
const LAST_STOP = /\.$/u;

/** Where what a workspace whose work is over had in `$TMPDIR/outputs/` is, by its paths there. */
export interface OutputsSaved {
  /** Those in the `carries` on `machine`; `why` its project's folder didn't take one, with a project. */
  carried: readonly { path: string; why?: string }[];
  carries: readonly string[];
  /** Where in its project's folder `kept` are; null for work of no project. */
  folder: string | null;
  kept: readonly string[];
  links: readonly string[];
  machine: string;
  remade: readonly string[];
}

/** That, as its starter is told of it ({@link workWords.outputsKeptNotice}). */
interface OutputsKept extends OutputsSaved {
  title: string;
  workspace: string;
}

/** What a finished item's workspace comes back as once it retired: its repository's clone, its private copy of a folder (`hasFiles`: with files it had changed), or a host-scope delegate's own folder. */
export type Reopened =
  | { kind: "clone" }
  | { copy: FolderCopy; hasFiles: boolean; kind: "folder" }
  | { folder: string; kind: "host" };

/** How a message that reopens a finished item finds its workspace: retired, so it is opened again first, or as far as the hub knows still there, which it makes sure of first. */
export type Reopening = Reopened | { kind: "stands" };

/** {@link Reopened}, in brackets after words that the workspace is opened again; and what has to happen first, when its machine can't do that yet. */
const openedAs = (how: Reopened): string => {
  switch (how.kind) {
    case "clone":
      return "(its clone is cut at the same path, at the commit it was on, its own commits with it)";
    case "folder":
      return `(with a new ${how.copy.form === "overlay" ? "view" : "copy"} of ${how.copy.folder} as it is now${how.hasFiles ? " and the files it had changed" : ""})${carryWords.onceUpdated(how.copy)}`;
    case "host":
      return `(it works in ${how.folder} itself, which is as it was)`;
    default:
      return unhandled("workspace", how);
  }
};

/** The `outputs/` of each of `carries`. */
const outputsIn = (carries: readonly string[]): string =>
  andList(carries.map((carry) => `${carry}/outputs/`));

/** The end of a sentence, taken off one said inside another. */
const SENTENCE_END = /[.\s]+$/u;

/** What ended a session's commands in the background for it ({@link workWords} `commandsEnded`). */
export type CommandsEnd = "finished" | "interrupted" | "moved" | "stopped";

/** A text's first sentence, without its full stop, or the colon a list follows. */
const FIRST_SENTENCE = /^.*?(?=:?\s*(?:\n|```|$)|\.(?:\s|$))/su;
/** How many of what a line is about it names: the rest are counted. */
const NAMED = 3;

export const workWords = {
  /**
   * The `type` parameter of delegate, start_session and task_create, read at
   * the moment of picking (the owner's word of 13 Dec: every type says what
   * it is and when to use it, so the parameter carries those words): one
   * general rule, what runs when none is named (`fallback`; undefined when
   * the default is no type this session may start, so a start must name
   * one), then each type in `types` with the model and effort it runs and
   * its own description.
   */
  typeParameter: (
    types: readonly TypeChoice[],
    fallback: string | undefined
  ) =>
    types.length === 0
      ? "The delegate type: none is configured for this session."
      : [
          fallback === undefined
            ? "The delegate type, one of these; the default type is none this session may start, so name one. Pick the type whose description fits the work."
            : `The delegate type. Pick the type whose description fits the work. With none named, the default type runs: ${fallback}. Choose a type above the default only where its own description says it fits.`,
          ...types.map(
            (type) =>
              `- \`${type.name}\` (${type.model}${type.effort ? `, ${type.effort} effort` : ""}): ${type.description.replace(/\s+/gu, " ").trim()}`
          ),
        ].join("\n"),
  /** The line a started delegate's reply opens its settings with: the type, model and effort it runs as. */
  ranAs: (
    type: string | undefined,
    model: string | undefined,
    effort: string | undefined
  ) =>
    `It runs as ${type ? `type \`${type}\`` : "no type"}${model ? `, ${model}` : ""}${effort ? ` at ${effort} effort` : ""}. `,
  /** A work item whose commits the hub pushed to `base`. */
  landedOn: (base: string) => `Landed on ${base}`,
  /**
   * Why a retired workspace is not cut again when the commit its clone was
   * on was kept as not read (hub workspaces.ts `archivedWords`, migration
   * 0428): no commit is known to cut it at.
   */
  headUnread: (workspace: string) =>
    `its workspace ${workspace} retired, and the record of the commit its clone was on does not read, so it is not cut again: a cut anywhere else could leave its commits behind.`,
  /**
   * A host-scope delegation refused (hub work-items.ts `hostProblem`,
   * `hostFolderProblem`): each `line` names a field and why it cannot go.
   */
  hostRefused: (lines: readonly string[]) =>
    `Host scope refuses ${lines.length === 1 ? "this" : "these"}:\n${lines.map((line) => `- ${line}`).join("\n")}`,
  /** The line of a cwd in workspace `ws`'s clone. */
  hostInClone: ({
    clone,
    machine,
    path,
    ws,
  }: {
    clone: string;
    machine: string;
    path: string;
    ws: string;
  }) =>
    `cwd ${path}: it is inside workspace ${ws}'s clone ${clone} on ${machine}, where a session runs inside that workspace's boundary. Name a folder outside every clone, or leave cwd out for the agent user's home.`,
  /** The line of a cwd that workspace `ws`'s session made outside its clone. */
  hostInScratch: ({
    machine,
    path,
    ws,
  }: {
    machine: string;
    path: string;
    ws: string;
  }) =>
    `cwd ${path}: on ${machine} it is in the scratch folder of workspace ${ws}, so what is there is that workspace's session's, and runs nowhere outside its boundary. Name a folder of the person's, or leave cwd out for the agent user's home.`,
  /**
   * What a delegate is told of its `$TMPDIR/outputs/` (core injected.ts
   * `scratchOutputsLine`): copied to `assets`, its item's folder in its
   * project's folder.
   */
  scratchOutputsCopied: (assets: string) =>
    `Files you leave in $TMPDIR/outputs/ are copied into the project's folder at ${assets}/ (each at its path under outputs/) when you finish and before this workspace goes; the hub's report names each path for your parent, and the project's delegates read them there with folder_read.`,
  /**
   * What a host-scope delegate is told of its `$TMPDIR/outputs/` (core
   * injected.ts `withHostLine`): its one way to hand a file of its machine
   * back, copied to `assets` as it finishes. Placeholder words, for a copy
   * pass.
   */
  hostOutputsCopied: (assets: string) =>
    `Your $TMPDIR is a scratch dir of your own on this machine. Files you leave in $TMPDIR/outputs/ are copied into the project's folder at ${assets}/ (each at its path under outputs/) when you finish: the one way a file of this machine reaches your parent, wherever it runs. The hub's report names each path for your parent, and the project's delegates read them there with folder_read.`,
  /** A host-scope delegate's scratch dir asked for by a name that is no workspace id (agent host-scratch.ts): nothing is read, made or removed. */
  hostScratchUnnamed: "a host scratch dir is named by its workspace's id",
  /** A file of `$TMPDIR/outputs/` asked for by a path that leads out of it, or through a link (agent host-scratch.ts): nothing is read. */
  outputUnnamed: (path: string) =>
    `${path.toWellFormed()} names no file in $TMPDIR/outputs/`,
  /** The README of a carry of outputs (agent host-scratch.ts `carryOutputs`). */
  outputsCarryReadme: (workspace: string, time: string) =>
    `# Outputs of workspace ${workspace}\n\nNo project's folder took these files, so they were saved here on ${time}. Each is in \`outputs/\` at the path it had in the delegate's \`$TMPDIR/outputs/\`.\n`,
  /**
   * The notice to the parent of what a workspace's `$TMPDIR/outputs/` held
   * that no report named, its work over (hub workspaces.ts
   * `keepScratchOutputs`): said as the files are kept, before it is known
   * whether the workspace goes or stays held. `kept` in the project's folder `folder`,
   * `carried` in the carries on `machine` with why each is there, and what
   * was not saved: the `links`, and the folders `remade` by their tools.
   */
  outputsKeptNotice: ({
    carried,
    carries,
    folder,
    kept,
    links,
    machine,
    remade,
    title,
    workspace,
  }: OutputsKept): string =>
    [
      `“${title}” left this in $TMPDIR/outputs/ of its workspace ${workspace}.`,
      ...(kept.length > 0
        ? [
            `In the project's folder, which folder_read reads:\n${kept.map((path) => `- ${folder}/${path}`).join("\n")}`,
          ]
        : []),
      ...(carried.length > 0
        ? [
            `${folder === null ? "Its files are" : "The project's folder does not take these, so they are"} on ${machine} in ${outputsIn(carries)}:\n${carried.map(({ path, why }) => `- ${path}${why ? `: ${why}` : ""}`).join("\n")}`,
          ]
        : []),
      ...workWords.outputsNotSaved({ links, remade }),
    ].join("\n\n"),
  /** What of a workspace's outputs is not saved, a sentence each. */
  outputsNotSaved: ({
    links,
    remade,
  }: Pick<OutputsSaved, "links" | "remade">): string[] => [
    ...(links.length > 0
      ? [`Links, which are not saved: ${links.join(", ")}.`]
      : []),
    ...(remade.length > 0 ? [workWords.outputsRemade(remade)] : []),
  ],
  /** The same in short, to whoever cleared the workspace: the folders the files are in, each at its path there. */
  outputsSaved: ({
    carried,
    carries,
    folder,
    kept,
    links,
    machine,
    remade,
  }: OutputsSaved): string => {
    const files = (count: number): string =>
      count === 1
        ? "1 file from its outputs is"
        : `${count} files from its outputs are`;
    return [
      ...(kept.length > 0
        ? [`${files(kept.length)} in the project's folder, in ${folder}/.`]
        : []),
      ...(carried.length > 0
        ? [`${files(carried.length)} on ${machine}, in ${outputsIn(carries)}.`]
        : []),
      ...workWords.outputsNotSaved({ links, remade }),
    ].join(" ");
  },
  /** The folders of a delegate's outputs that are not kept, since a tool makes each again (agent folder-inventory.ts `isRemade`). */
  outputsRemade: (folders: readonly string[]): string =>
    `Folders their tools make again, which are not saved: ${folders.map((one) => one.toWellFormed()).join(", ")}.`,
  /** That notice's headline. */
  outputsKeptHeadline: (title: string, files: number) =>
    files === 0
      ? `“${title}” left things in its outputs that are not saved.`
      : `“${title}” left ${files === 1 ? "1 file" : `${files} files`} in its outputs; each is saved.`,
  /** Why an output's name is refused: the hub names a file by its UTF-8 path. */
  outputNameUnread: "its name is not UTF-8",
  /** Why a closing workspace stays: its outputs could not be kept, `folder` where in its project's folder they go, null for work of no project. */
  outputsNotKept: (folder: string | null, why: string) =>
    `its $TMPDIR/outputs/ could not be ${folder === null ? "saved on its machine" : `copied into ${folder}/ of its project's folder`}, so it stays: ${why}`,
  /** A finish or close that waits for its machine's agent, which is from before it handed outputs over one file a call. */
  outputsWaitForUpdate: (machine: string) =>
    `CawCo on ${machine} is too old to hand over the files in $TMPDIR/outputs/, so they stay there until it updates.`,
  /** Outputs the project's folder does not take, as finish_item sends them back (hub landing-run.ts `outputsProblem`). */
  outputsUnfit: (files: readonly { path: string; why: string }[]) =>
    `The project's folder does not take ${files.length === 1 ? "this output" : "these outputs"}: ${files.map((one) => `${one.path.toWellFormed()} (${one.why.replace(LAST_STOP, "")})`).join("; ")}. Make each one fit, or leave it out.`,
  /** The outputs of a finished item that the project's folder turned down as they were copied, in its parent's report. */
  outputsTurnedDown: (files: readonly { path: string; why: string }[]) =>
    `Not copied:\n${files.map((one) => `- ${one.path.toWellFormed()}: ${one.why}`).join("\n")}`,
  /** What becomes of outputs that did not arrive, in a parent's report. */
  outputsStillThere:
    "They are still in its workspace. You are told where each is kept when it closes.",
  /** The heading over an earlier summary of the same work in a pull request's body, read on the forge (hub landing-run.ts `pullRequestBody`). */
  earlierNotes: "## Earlier notes on this change",
  /**
   * The last lines of a pull request a session's work opened, for a reader on
   * the forge: what made it, and `link`, the session's own `cawco:` link
   * (`task`: the task it was an attempt at).
   */
  pullRequestFrom: (task: string | null, link: string) =>
    `A CawCo session made this change${task ? `, as an attempt at the task “${task}”` : ""}. To read its report and transcript, paste this into Find in CawCo: \`${link}\``,
  /** The heading over what an item handed in with a finish_item that did not go through, in its parent's report (hub landing-run.ts `earlierBlock`). */
  handedInEarlier:
    "Handed in earlier, with a finish_item that did not go through",
  /**
   * How a brief or a handoff names the files sent with it (core injected.ts
   * `withInputsLine`): the folder they landed in, as the receiver names it,
   * then each.
   */
  inputsIn: (folder: string) =>
    `Files sent with this message are in ${folder}: `,
  /**
   * One entry of a message's list of inputs: a file by its name, a folder
   * once by its name and how many files it lands as, and where it was read
   * when that is known (core injected.ts `inputsOnce`).
   */
  inputNamed: ({
    files,
    from,
    name,
  }: {
    files: number;
    from?: string;
    name: string;
  }) => {
    const notes = [
      ...(files > 1 ? [`${files} files`] : []),
      ...(from ? [`from ${from}`] : []),
    ];
    return notes.length > 0 ? `${name} (${notes.join(", ")})` : name;
  },
  /**
   * A handoff's inputs refused for whom they would go to (hub work-items.ts
   * `handOff`): files go only where handoff's own relations reach.
   */
  inputsNotTheirs: (receiver: string) =>
    `Inputs go only to your parent, a session you delegated or started, or your project's conversation; ${receiver} is none of them. Hand off without inputs.`,
  /**
   * The one refusal of inputs for their size (hub work-items.ts
   * `handInto`): together they need more than the disk their inputs folder
   * is on has free, asked before the first is written. `needed` and `free`
   * as core `humanSize` says them; `machine` as the fleet names it. It
   * reaches the caller under the hub's own `inputs: ` (work-items.ts
   * `inputsLine`).
   */
  inputsNoRoom: (needed: string, free: string, machine: string) =>
    `they come to ${needed}, and the disk they land on in ${machine} has ${free} free; free space there, or hand fewer files`,
  /** Who a write CawCo made into a session's workspace was for, when the person saved it (core injected.ts `withWrittenLine`). */
  writtenForPerson: "the person",
  /** An input that is no such file by the time it is read: gone, or a link in its place. */
  inputMoved: (named: string) =>
    `${named} is no longer the file it was when it was named; name it again`,
  /**
   * An input that changed size between being named and being read (agent
   * inputs.ts `readInputs`): what was read of it would not be the file.
   */
  inputChanged: (named: string, was: number, now: number) =>
    `${named} was ${was} bytes when it was named and is ${now} now; hand it again once it stops changing`,
  /**
   * The files other sessions handed a session that goes on in a new
   * conversation on another machine (hub work-items.ts `filesGoOn`), in that
   * conversation's opening: `lines`, one for each folder of them.
   */
  inputsWentOn: (lines: readonly string[]) =>
    ["## Files other sessions handed over", ...lines].join("\n"),
  /** One of its folders, brought to `now`. */
  inputsBrought: (was: string, now: string) =>
    `What stood in ${was} is now in ${now} on this machine: read it there wherever a path here names the first.`,
  /** One of its folders that could not be brought. */
  inputsLeft: (was: string, machine: string, why: string) =>
    `What stands in ${was} could not be brought from ${machine}: ${why} Ask whoever handed it over to send it again if you need it.`,
  /** What a `finish_item` answers whose landing its machine's absence cut off: it stands, and nobody has to call for it again. */
  landingWaits: (machine: string) =>
    `Your landing isn't over: ${machine} went away in the middle of it. It goes on by itself once ${machine} is back. End your turn.`,
  /**
   * A landing let go of: its machine's agent ended by itself twice in the
   * middle of it. `where` it lands: a folder's path, or "main in cawco".
   */
  landingEndedAgent: (machine: string, where: string) =>
    `CawCo's agent on ${machine} ended twice while landing this work in ${where}, so the landing was cut off and isn't tried again by itself. Some of the work may stand there: look, then call finish_item to land the rest.`,
  /**
   * What a `finish_item` that did not end its item came to, as {@link quiet}
   * quotes it to the delegate's parent: the first sentence its delegate read
   * (`said`), and what that is `about` (files, criteria), the first few named
   * and the rest counted.
   */
  cameTo: (said: string, about: readonly string[] = []) => {
    const first = FIRST_SENTENCE.exec(said)?.[0] ?? said;
    const more = about.length - NAMED;
    return about.length === 0
      ? first
      : `${first}: ${about.slice(0, NAMED).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  },
  /** Why an item failed that did nothing more for three turns: with what its last `finish_item` {@link cameTo}; `handedIn` with none kept, by a hub before that was; or it called none. */
  quiet: (cameTo: string | null, handedIn: boolean) => {
    if (cameTo !== null) {
      return `did nothing for three turns in a row, with nothing running. Its last finish_item came to this: “${cameTo}.”`;
    }
    return handedIn
      ? "handed in its work, which has not landed, then did nothing for three turns in a row, with nothing running"
      : "did nothing for three turns in a row, with nothing running, and never called finish_item";
  },
  /** What a `finish_item` {@link cameTo} once its change was checked: the criteria named after it are unmet. */
  criteriaUnmet: (decider: string) =>
    `${decider} checked it, and acceptance criteria are unmet`,
  /** What a `finish_item` {@link cameTo} once its design was checked: the places named after it must be fixed. */
  designUnmet: "The design system check found what must be fixed",
  /**
   * A delegate's start was held (hub start-holds.ts `startHold`) with its
   * inputs waiting at the hub for its launch, and the hub restarted before
   * it went (hub work-items.ts `startSent`): they were held in its memory.
   */
  inputsLostToRestart:
    "the hub restarted before they were in, and they went with it. Delegate it again.",
  /**
   * Inputs that failed partway across (hub work-items.ts `handInto`): what
   * had landed was taken out again, so none is presented as delivered.
   */
  inputsCleared: (why: string) =>
    `${why} What of them had landed was removed, so none of them was delivered.`,
  /**
   * An item's outputs refused for their size (hub landing-run.ts
   * `outputsProblem`): together they need more than the disk the project's
   * folder is on has free. `needed` and `free` as core `humanSize` says them.
   */
  outputsNoRoom: (needed: string, free: string) =>
    `The outputs come to ${needed}, and the disk the project's folder is on has ${free} free; free space there, or hand in fewer files.`,
  /**
   * A machine's ask of where a project's large files live, refused: it holds
   * no place of the project, a checkout or a delegate workspace (hub
   * server.ts `lfsMachineProject`). `machine` as the fleet names it: the
   * words are read off that machine, on the board and in a parent's report.
   */
  lfsNoPlace: (machine: string, project: string) =>
    `${machine} holds no place of ${project}, neither a checkout nor a workspace.`,
  /** What a delegate of no project is told of its `$TMPDIR/outputs/`: nothing there is collected. */
  scratchOutputsNoProject:
    "This item belongs to no project, so nothing in $TMPDIR is collected: what your parent needs goes in your report or a commit.",
  /**
   * A start refused by its caller's may-start list (core `MayStart`; hub
   * work-items.ts `mayStartRefusal`), before anything spawns: a leaf that may
   * start nothing, or none of what it asked for.
   */
  leafRefusal:
    "This session is a leaf: it may not delegate or start sessions. Do the work yourself, or handoff to your parent session.",
  /**
   * What a `delegate` call's answer adds when a warm session already owns
   * the work (hub work-items.ts `warmOwner`): that session, by its link and
   * handle; what it owns; how long its cache stays warm; and the call that
   * gives it the work, a handoff while it runs, a follow-up in its
   * workspace once it reported.
   */
  warmOwner: (owner: {
    link: string;
    handle: string;
    owns: string;
    minutes: number;
    /** Its workspace, once it reported; absent while it runs. */
    workspace?: string;
  }) =>
    `${owner.link} (${owner.handle}) already owns ${owner.owns}, and its cache stays warm for ${owner.minutes} more ${owner.minutes === 1 ? "minute" : "minutes"}. If this is more of its work, stop_delegate this one and give that session the brief: ${
      owner.workspace
        ? `delegate({ workspace: "${owner.workspace}", title, prompt })`
        : `handoff({ target: "${owner.handle}", message })`
    }.`,
  /** `type`: the caller's own delegate type, when it has one. */
  mayStartOnly: (type: string | null, allowed: readonly string[]) =>
    `${type ? `This session's type ${type}` : "This session"} may start only: ${allowed.join(", ")}.`,
  /** What a delegate is told it may start, as `delegate` answers its parent. */
  startsDelegates: (allowed: readonly string[]) => {
    if (allowed.includes("any")) {
      return "It may spawn delegates of its own.";
    }
    return allowed.length === 0
      ? "It is a leaf: it cannot delegate further."
      : `It is a leaf that may start only: ${allowed.join(", ")}.`;
  },
  /**
   * A delegate whose start the hub holds while its machine takes none (hub
   * server.ts `startHold`): `why` is the hold's sentence, "studio-mac
   * is installing an update". The start goes by itself once the hold ends
   * (`flushOwedStarts`). `heldStart` opens `delegate`'s answer in place of
   * "Started …:"; `heldStartListed` is its fact on `delegate_list`'s line.
   */
  heldStart: (link: string, label: string, why: string) =>
    `Held ${link}, ${label}: ${why}, so the hub holds its start and starts it once that is over. It is `,
  heldStartListed: (why: string) =>
    `start held: ${why}; it starts once that is over`,
  /** When a parent hears from its delegate, as `delegate` and a continue answer it. */
  reportArrives:
    "Its report arrives once it calls finish_item and the hub has landed its work: its commits are the evidence, its report the loose ends you pick up.",
  /**
   * The title of your notice of a blocked item: what its session starts
   * with is missing (hub work-items.ts `blockIfMissing`).
   */
  blockedTitle: (title: string) => `${title} is blocked`,
  /**
   * What a session is told of each background task a move, a restart or a
   * kill ended with its process (hub server.ts `endedByMoveWords`,
   * `cutTasksWords`).
   */
  interrupted:
    "Each was interrupted, its outcome unknown: it may or may not have finished what it started.",
  /**
   * Said under `program`'s own failure when the workspace's sandbox is why
   * it failed (agent boundary/shims.ts `writeHostOnlyShims`).
   */
  hostOnly: (program: string): string =>
    `${program} can't work in this workspace: its sandbox refused it, nothing is wrong with the machine. Work on the machine itself is for a delegate started with \`host\`: start one, or ask your parent for one.`,
  /**
   * What a session is told of a command of its own that ended after its
   * turn, where its harness doesn't tell it (agent codex-session.ts,
   * agy-runtime.ts `#asideUpdated`): `command` as the harness names it,
   * `output` what it printed.
   */
  commandEnded: (command: string | null | undefined, output: string) =>
    `[CawCo] A command you ran in the background has ended${command ? `: ${command}` : "."}\n\n${output}`,
  /** The transcript's row for a command that ran in the background and ended, as Claude Code words its own: `how` its exit code, or why it has none. */
  backgroundEnded: (
    command: string,
    status: "completed" | "failed",
    how: string
  ) => `Background command "${command}" ${status} (${how})`,
  /** The transcript's row for a command Codex ended, in the background or not: Codex doesn't say which (agent codex-items.ts `commandEnd`). */
  commandStopped: (command: string) => `Command "${command}" stopped`,
  /**
   * What a session is told as it starts again of the commands that went on
   * without its last process (agent kept-jobs.ts): `why` is that process's
   * end, `harness` what tells it meanwhile that they were stopped.
   */
  keptRunning: (
    why: "continued" | "moved" | "restarted",
    harness: string,
    commands: readonly {
      command?: string;
      description: string;
      output: string;
      pid: number;
      taskId: string;
    }[]
  ): string => {
    const one = commands.length === 1;
    const opening = {
      continued: "This conversation goes on from another one.",
      moved: "You were moved to another account.",
      restarted: "CawCo started your process again.",
    }[why];
    return [
      `${opening} ${one ? "A command it had" : `${commands.length} commands it had`} in the background still ${one ? "runs" : "run"}. If ${harness} says ${one ? "it was" : "they were"} stopped, that is wrong: don't start ${one ? "it" : "them"} again.`,
      ...commands.map(
        ({ command, description, output, pid, taskId }) =>
          `- Background task ${taskId}: ${description}. Pid ${pid}. Its output goes to ${output}.${command ? `\n    ${command.split("\n").join("\n    ")}` : ""}`
      ),
      `You are told when ${one ? "it ends" : "each ends"}. ${harness}'s own task tools no longer reach ${one ? "it" : "them"}: read the output file, and end ${one ? "it" : "one"} with \`kill -TERM -<its pid>\`.`,
    ].join("\n");
  },
  /** What a session is told as a command of {@link keptRunning} ends; how it exited is nobody's to know, as nothing of its own waits on it. */
  keptEnded: (
    taskId: string,
    description: string,
    output: string,
    said: string
  ): string =>
    `Background task ${taskId} has ended: ${description}. Its exit status isn't known, as it ran on without the process that started it. ${said ? `The last of its output, from ${output}:\n\n${said}` : `It printed nothing to ${output}.`}`,
  /** What a session is told of its background task `taskId` that ended with the harness server it ran in, or as the session left that server (`how`: `either` where it isn't known which); `command`, where the harness still names it. */
  endedWithServer: (
    harness: string,
    taskId: string,
    command: string | undefined,
    how: "either" | "stopped"
  ): string =>
    `Background task ${taskId} has ended${command ? `: ${command}` : ""}. The ${harness} server it ran in stopped${how === "either" ? ", or this session has left it" : ""}. No result of it was heard before that. What it had done by then stands; look at that before you start it again.`,
  /** What an OpenCode session is told of the background commands ended for it, with its next turn: each by its id, and its command where it is known. */
  commandsEnded: (why: CommandsEnd, commands: readonly string[]): string => {
    const what = {
      finished: "Your work item's end",
      interrupted: "The interrupt",
      moved: "The move of your folder",
      stopped: "The stop of this session",
    }[why];
    return `[CawCo] ${what} also ended what you had running in the background:\n${commands.map((command) => `- ${command}`).join("\n")}`;
  },
  /** Why an item is blocked: its delegate type was deleted (hub work-items.ts `blockIfMissing`). */
  missingType: (name: string) =>
    `Its delegate type “${name}” was deleted, so its session isn't started again without it. Put the type back, or stop the item.`,
  /** Why an item is blocked: its machine left the fleet. */
  missingMachine: (name: string) =>
    `Its machine ${name} is no longer in the fleet, so its session can't start again. Add the machine back, or stop the item.`,
  /** Why an item is blocked: the account its session runs on is gone. */
  missingAccount: (name: string) =>
    `The account it runs on (${name}) is gone, so its session isn't started again on another one. Add the account back, or stop the item.`,
  /**
   * A budget that did not read whole when budgets became columns (hub
   * migration 0398, its column `budget_unread`), as it was stored, cut
   * short: why the work it governs stops.
   */
  budgetUnread: (stored: string) =>
    `its budget was stored as “${quote(stored)}”, which does not read as dollars above 0 (usd) and whole numbers from 1 (turns, minutes), so the hub cannot tell what it may spend`,
  /** A live item stopped because its own budget does not read (`budgetUnread`). */
  budgetUnreadStopped: (why: string) =>
    `The hub stopped this item: ${why}. Start the work again with a budget that reads.`,
  /** A work item refused, or a project's dispatch paused, because its project's budget does not read (`budgetUnread`). */
  projectBudgetUnread: (name: string, why: string) =>
    `${name} starts no work item: ${why}. Set the project's budget again, or clear it, and its work starts.`,
  /**
   * Why no attempt at a task starts (hub dispatch.ts `startable`, and the
   * task's `startProblem`): its file's `budget:` line does not read; `why`
   * is what does not, quoted from the line.
   */
  taskBudgetUnread: (path: string, id: string, why: string) =>
    `${path} has a budget line that does not read, so no attempt at ${id} starts until it reads or is taken out: ${why}`,
  /**
   * Why no attempt at a task starts (hub dispatch.ts `startable`, and the
   * task's `startProblem`): its file's `outputs:`, `owns:`, `checks:`,
   * `accounts:` or `waits_on:` line does not read whole as its list; `why`
   * is what does not, quoted from the line.
   */
  taskListUnread: (path: string, id: string, why: string) =>
    `${path} has a list line that does not read, so no attempt at ${id} starts until it reads: an entry it leaves out would widen what the attempt does. ${why}`,
  /**
   * A work item's landing refused because its outputs did not read as they
   * became rows (hub schema.ts `workItems.outputsUnread`); `stored` is the
   * list as it was stored.
   */
  outputsUnreadRefused: (stored: string) =>
    `Not landed: this item's outputs, stored as “${quote(stored)}”, do not read, so the hub cannot tell which of its files are outputs to keep off the base branch, and it pushes nothing. Its outputs that read are collected; start the work again with its outputs named.`,
  /** A routine's run skipped because its budget does not read (`budgetUnread`). */
  routineBudgetUnread: (why: string) =>
    `The run is skipped: ${why}. Set the routine's budget again, or clear it, and its runs start.`,
  /**
   * A queued `delegate` held (hub queued_work_items.request_unread): what
   * the hub kept of its call did not read as a delegate call when that
   * column gained its schema, so no part of it is read as what it asked.
   */
  queuedRequestUnread: (stored: string) =>
    `the call the hub kept for it while it waited, “${quote(stored)}”, does not read as a delegate call, so the hub cannot tell what it asked: its brief, its limits, what it may start or the files it owns`,
  /** Its parent told once that a queued delegate is held (`queuedRequestUnread`). */
  queuedHeld: (title: string, id: string, why: string) =>
    `Your queued delegate “${title}” (${id}) is held and will not start: ${why}. Withdraw it with stop_delegate and delegate the work again.`,
  /**
   * A queued attempt held (hub queued_task_starts.asked_unread): what the
   * `delegate` naming its task asked did not read when that column gained
   * its schema, so it does not start as though it asked nothing.
   */
  queuedAskUnread: (stored: string) =>
    `Queued start held: delegate ask unreadable (“${quote(stored)}”). Starting or moving the task replaces it.`,
  /** Where a retired workspace's commits went (hub workspaces.ts `carryNotice`): its carry's folder on its machine. */
  carriedTo: (carry: string) =>
    `what it held that is nowhere else was saved to the carry ${carry}`,
  /**
   * The notice to the session that started a workspace's work, as it
   * retires with its commits in a carry (hub workspaces.ts `carryNotice`):
   * `ws` its handle, `title` its latest item's, `again` whether it can be
   * cut again.
   */
  carriedNotice: (
    ws: string,
    title: string,
    carry: string,
    machine: string,
    path: string,
    again: boolean
  ) =>
    `Workspace ${ws} of “${title}” retired: its work lands none, so ${workWords.carriedTo(carry)} on ${machine} (its README says how to take each part back), and its clone ${path} is gone. ${again ? "A handoff or a follow-up to it cuts it again with what that carry holds." : "It can't be cut again: its folder was no git clone any more, so no commit of it is known."}`,
  /** That notice's headline. */
  carriedHeadline: (ws: string, carry: string, machine: string) =>
    `Workspace ${ws} retired; what it held is in the carry ${carry} on ${machine}.`,
  /**
   * The notice to the session that started a workspace's work, whose machine
   * saved what it held, `holds`, in a close the hub never heard of; `again`,
   * whether it is made again with it; `copy`, a folder workspace's.
   */
  savedNotice: ({
    again,
    carry,
    copy,
    holds,
    machine,
    title,
    ws,
  }: {
    again: boolean;
    carry: string;
    copy: FolderCopy | undefined;
    holds: string;
    machine: string;
    title: string;
    ws: string;
  }) =>
    `Workspace ${ws} of “${title}” was put away holding ${holds}. That is in the carry ${carry} on ${machine}. ${again ? `A handoff or a follow-up to it makes it again with all of that${carryWords.onceUpdated(copy)}.` : "It can't be made again; the carry's README says how to take each part back."}`,
  /**
   * The same when some or all of what it held is missing: `missing` says it
   * ({@link workWords.missing}); `again`, whether it is made again, absent
   * for one that still stands; `copy`, a folder workspace's whose carry is put
   * back then.
   */
  missingNotice: (
    ws: string,
    title: string,
    missing: string,
    again?: boolean,
    copy?: FolderCopy
  ): string => {
    const said = `Workspace ${ws} of “${title}” is missing work. ${missing}`;
    if (again === undefined) {
      return said;
    }
    return `${said} ${again ? `A handoff or a follow-up makes the workspace again without that${carryWords.onceUpdated(copy)}.` : "The workspace can't be made again."}`;
  },
  /** The carries that may have what is missing. */
  lookIn: (carries: readonly string[], machine: string): string =>
    `Look in ${andList(carries)} on ${machine}.`,
  /** That notice's headline. */
  missingHeadline: (ws: string) =>
    `Workspace ${ws}: some of its work is missing.`,
  /**
   * What a workspace was known to hold, `holds` (undefined for one nobody read
   * since its session worked), and what there is of it as it is put away: `short`, in the carry `carry` or, with none, where it
   * stands; nothing with neither. `others`, the carries that may have some
   * of it; `copy`, a folder's view or copy, whose files may be in the folder
   * by another way.
   */
  missing: ({
    carry,
    copy,
    holds,
    machine,
    others = [],
    short,
  }: {
    carry: string | undefined;
    copy: FolderCopy | undefined;
    holds: string | undefined;
    machine: string;
    others: readonly string[] | undefined;
    short: string | undefined;
  }): string => {
    const look = workWords.lookIn(others, machine);
    if (short !== undefined) {
      return `It held ${holds}, and ${carry ? `the carry ${carry} on ${machine}` : "its copy now"} has ${short || "less"}. ${others.length > 0 ? look : "No other copy was found."}`;
    }
    const held = holds
      ? `It held ${holds}, and that`
      : "What it held isn't known: it wasn't read while its session worked, and it";
    return `${held} was gone when it was put away. ${others.length > 0 ? `No whole copy was found. ${look}` : `No copy of it is in ~/.cawco/carries on ${machine}.`}${copy ? ` See whether it reached ${copy.folder}.` : ""}`;
  },
  /**
   * What a held workspace whose clone CawCo did not read is (core
   * `WorkspaceHolding.refused`, `refused` its machine's words: "<clone>/.git/config
   * sets <key>, which CawCo does not run git under"), and the ways on: the
   * session continuing it, or the person on its machine, undoes that in the
   * clone, and it retires as that work ends, or archives when asked again.
   * Discarding it as it is cannot: nothing of it can be carried unread.
   */
  refusedHeld: (
    ws: string,
    machine: string,
    refused: string,
    size: string,
    path: string
  ) =>
    `Workspace ${ws} on ${machine} was not archived and nothing was deleted: ${refused}, so CawCo could not read what its clone holds (${size} at ${path}). It is held. Continue it (delegate with workspace: "${ws}") and have that session undo that in its clone, and it retires as that work ends; or undo it yourself on ${machine}, then archive or discard it again.`,
  /**
   * The folder of its own a deleted session left behind (hub
   * own-folder-settle.ts), asked to be archived while it holds work:
   * `session` its name, `holds` what it holds in words, `path` where that is.
   */
  leftHeld: (
    session: string,
    machine: string,
    holds: string,
    size: string,
    path: string
  ) =>
    `The folder of the deleted session “${session}” on ${machine} holds ${holds} (${size} at ${path}), so nothing was deleted. Commit or move out what it holds and the folder goes by itself, or pass discard: true to save it to a carry in ~/.cawco/carries on ${machine} and remove the folder: a session started or resumed there has it again.`,
  /** Such a folder, as a sentence's subject. */
  leftFolder: (session: string) =>
    `The folder of the deleted session “${session}”`,
  /** A delegation asked to go on in such a folder, or from it, refused. */
  leftNotContinued: (session: string, path: string) =>
    `${path} is the folder the deleted session “${session}” left behind, not a delegate's workspace. A session started there has the folder with what it holds, put away or not (start_session with cwd: "${path}").`,
  /**
   * A clearing that left the workspace as it was, `name` it: `why`, that it
   * could not be made again, what a copy would hold, and how to have it go
   * all the same; with no reason, that its machine did not do it.
   */
  notCleared: ({
    holds,
    machine,
    name,
    place,
    why,
  }: {
    holds: string;
    machine: string;
    name: string;
    place: string;
    why: string | undefined;
  }) =>
    why
      ? `${name} on ${machine} was not cleared and nothing was deleted, because ${why}. It holds ${holds} (${place}). Ask again and it goes all the same: its files are saved to a carry in ~/.cawco/carries on ${machine}.`
      : `${name} on ${machine} was not cleared this time and nothing was deleted: it still holds ${holds} (${place}). Ask again in a while. If it stays, update CawCo on ${machine}.`,
  /**
   * Said under the failure of a delegate whose workspace's copy was gone as
   * its session was to start again (hub work-items.ts `copyLost`): what it
   * held, `holds`, as it was last read, or that no one knows; and the
   * `carries` that have some of it, from when it was put away before.
   */
  copyLost: (
    ws: string,
    holds: string | undefined,
    carries: readonly string[],
    machine: string
  ): string => {
    const known = holds
      ? `Workspace ${ws} was last seen to hold ${holds}. What its session did there since isn't known.`
      : `What workspace ${ws} held isn't known: it wasn't read while its session worked.`;
    return carries.length > 0
      ? `${known} ${workWords.lookIn(carries, machine)}`
      : known;
  },
  /** Why nothing goes on in a held workspace whose folder is no copy of its own any more, and how what it holds is saved. */
  copyBroken: (ws: string, path: string, holds: string) =>
    `Work can't go on in workspace ${ws}: ${path} is no git clone any more. It holds ${holds}. Clear it (discard_workspace with workspace: "${ws}") to save that.`,
  /** Why a retired workspace, or a stage's clone, is not made: a folder stands at its `path`, and could not be moved out of the way (`why`, a sentence of its own: words/found-folder.ts `stays`). */
  stillStands: (path: string, why: string) =>
    `a folder already stands at ${path}, where it would be made. ${capitalised(why.replace(SENTENCE_END, ""))}.`,
  /** Such a `why`: its machine's agent can't judge what stands there. */
  olderLeaves: (machine: string) =>
    `the CawCo on ${machine} is older and can't tell whose it is`,
  /** Why a message to a cleared workspace's session did not go: `why` it could not be made again, and where what it held is (hub work-items.ts `recutFor`). */
  notCutAgain: (ws: string, why: string, carry: string | null) =>
    `Its workspace ${ws} retired and could not be cut again: ${why}${carry ? `${SENTENCE_END.test(why) ? "" : "."} What was saved of ${ws} is in ${carry}. Send this again once that is put right.` : ""}`,
  /** The same for a reason that passes, a workspace that stands where nothing can look now among them: the message is kept, and the cut asked again until it goes. */
  cutAgainWaits: (ws: string, why: string) =>
    `Its workspace ${ws} can't be opened yet: ${why.replace(SENTENCE_END, "")}. What it was sent is kept, and CawCo keeps trying, so the session goes on by itself once that is over.`,
  /** What `handoff` answers of a message kept while its session's workspace is opened again, or looked at first. */
  keptForReopen: (how: Reopening) =>
    `${how.kind === "stands" ? "Its work was over, so the hub first makes sure that its workspace is still there" : `Its workspace retired once its work was over, so the hub opens it again first ${openedAs(how)}`}; the message is kept at the hub and goes to the same session, on its transcript, once that is done.`,
  /** The same, before what it says of the message, of a workspace opened again for the handoff's inputs. */
  reopenedForInputs: (how: Reopened) =>
    `Its workspace had retired once its work was over, so the hub opened it again first ${openedAs(how)}, and wrote the inputs there before the message went.`,
  /** A delegate whose files were waited for, and whose workspace can't be made yet, said once to the session that asked for it. */
  queuedCutWaits: (title: string, why: string) =>
    `Your queued delegate “${title}” can't start yet: ${why.replace(SENTENCE_END, "")}. It stays queued, and starts by itself once that is over.`,
  /** Why a workspace wasn't made: the `disk` it goes on is full, or the person's `quota` there used up. */
  diskFull: (disk: string, free: string, quota: boolean) =>
    quota
      ? `your quota on the disk at ${disk} is used up`
      : `the disk at ${disk} is full (${free} free)`,
  /** Why a workspace wasn't made: nothing stands where the folder it is made from was. */
  folderMissing: (path: string) => `the folder ${path} is missing`,
  /** A folder workspace not made again: its machine's agent can't put its files back. */
  olderAgentKeeps: (machine: string, carry: string | undefined) =>
    `${machine} runs an older CawCo, which can't put back the files it had changed${carry ? `. They are safe in ${carry}` : ""}. Update CawCo there`,
  /** The notice to the session that started its work as it becomes held so ({@link workWords.refusedHeld}): `title` its latest item's. */
  refusedNotice: (
    ws: string,
    title: string,
    machine: string,
    refused: string,
    size: string,
    path: string
  ) =>
    `Workspace ${ws} of “${title}” is yours to decide. ${workWords.refusedHeld(ws, machine, refused, size, path)}`,
  /** That notice's headline. */
  refusedHeadline: (ws: string) =>
    `Workspace ${ws} is held: CawCo did not read its clone.`,
  /** `stop_delegate`'s word on a stopped item's workspace that holds work (`held`, in words): held, its stopper's to decide. */
  stopHolds: (ws: string, held: string) =>
    `Its workspace ${ws} holds ${held}, so it is held, not retired, once its session ends.`,
  /**
   * What a clearing does past its carry, after "and", and that it comes
   * back: `copy`, a folder workspace's view or copy of the person's folder,
   * which is never touched; none for a repository's clone.
   */
  removes: (copy?: FolderCopy) =>
    copy
      ? `removes its private ${copy.form === "overlay" ? "view" : "copy"} of ${copy.folder}; the folder itself is not touched, and its session gets those files back when it goes on${carryWords.onceUpdated(copy)}`
      : `removes the clone; its session gets it all back when it goes on, but for ${workWords.notSaved}`,
  /** What a clone's carry does not hold. */
  notSaved: "what a tool makes again (installed packages, a build)",
  /** How much of the disk a view of a folder takes: its own files, never the folder's. */
  ownFiles: (size: string, folder: string) =>
    `${size} of its own files, kept apart from ${folder}`,
  /** `discard_workspace`'s answer: `carry`, where what it held is, or null when it held nothing that is nowhere else; `comesBack`, whether it is made again when its session goes on. */
  discardedNow: ({
    carry,
    comesBack,
    copy,
    missing,
    ws,
  }: {
    carry: string | null;
    comesBack: boolean;
    copy: FolderCopy | undefined;
    /** What it was known to hold and there is not all of (`missing` above). */
    missing?: string;
    ws: string;
  }): string => {
    const gone = copy
      ? `its private ${copy.form === "overlay" ? "view" : "copy"} of ${copy.folder} is gone. The folder itself was not touched.`
      : "its clone is gone.";
    if (missing && !carry) {
      return `Archived workspace ${ws}, and nothing was saved. ${missing}`;
    }
    if (!carry) {
      return `Archived workspace ${ws}: it held nothing that is nowhere else, so no carry was written, and ${gone}`;
    }
    const again = comesBack
      ? `A handoff to its session, or delegate with workspace: "${ws}", makes it again with all of that${copy ? carryWords.onceUpdated(copy) : `, but for ${workWords.notSaved}`}.`
      : "Nothing makes it again.";
    return `Cleared workspace ${ws}: what it held that was nowhere else is in the carry ${carry} on its machine, and ${gone} ${again}${missing ? ` Some is missing. ${missing}` : ""}`;
  },
  /**
   * `discard_workspace`'s answer for a host-scope delegate's workspace, which
   * has no copy: `folder`, where it ran on `machine`.
   */
  hostDiscarded: (ws: string, folder: string, machine: string) =>
    `Cleared workspace ${ws}: its $TMPDIR on ${machine} is gone. ${folder}, where it worked, is as it was, and a handoff to its session goes on there.`,
  /** Why a workspace cleared with no word of where to make it again is not (hub workspaces.ts `archivedWords`): before 2026-12-26 by hand, or for good. */
  discarded: (ws: string, carry: string, machine: string, copy?: FolderCopy) =>
    `its workspace ${ws} was let go of: what it held is in the carry ${carry} on ${machine}, and its ${copy ? `private ${copy.form === "overlay" ? "view" : "copy"} of ${copy.folder}` : "clone"} is gone.`,
  /**
   * A retry that can't go on in its last attempt's workspace right now, and
   * starts nothing: its work is there, so a new clone would leave it behind
   * (hub work-items.ts `readyAgain`).
   */
  retryWaits: (ws: string, machine: string, why: string) =>
    `The last attempt's workspace ${ws} on ${machine} can't be used right now: ${why.replace(SENTENCE_END, "")}. That attempt's work is kept, and nothing was started. Retry once that is over, or use task_start to begin again without that work.`,
  /** Why a retry can't go on in its last attempt's workspace, ever, and where its work is (hub work-items.ts `reusable`). */
  retryFresh: {
    /** Its clone was deleted by something other than CawCo. */
    cloneGone: (ws: string, path: string, machine: string) =>
      `the clone of its workspace ${ws}, ${path} on ${machine}, is no longer there, and CawCo didn't remove it. What it hadn't pushed is lost`,
    /** It is on a machine the task may not run on. */
    elsewhere: (ws: string, path: string, machine: string) =>
      `its workspace ${ws} is on ${machine}, where this task may not run. Its work is still there, at ${path}`,
    /** The hub has no record of it. */
    unrecorded: (ws: string) =>
      `the hub has no record of its workspace ${ws}, nor of where its work went`,
    /** It ran in no folder of the project's, so an attempt can't land from there. */
    otherFolder: (path: string, machine: string) =>
      `it worked in ${path} on ${machine}, which is no folder of this project's`,
    /** It ran on the machine itself, with no clone. */
    host: (path: string, machine: string) =>
      `it worked on ${machine} itself, in ${path}, with no clone of its own. What it changed is there`,
    /** The section of the new session's brief. */
    brief: (why: string) =>
      `## Your workspace is new\n\nIt holds nothing of the last attempt: ${why.replace(SENTENCE_END, "")}.`,
  },
  /** Why a workspace is not made again where it was: it was a view of `folder`, a git repository, and CawCo makes none of those any more. `carry` holds what it had changed, when it had. */
  notMadeAgain: (ws: string, folder: string, carry?: string) =>
    `workspace ${ws} worked on a view of ${folder}, a git repository, and a repository's workspace is a clone of its own now, so it isn't made again${carry ? `. The files it had changed are in the carry ${carry}` : ""}`,
  /** `discard_workspace` refused: whose the workspace is to decide (hub workspaces.ts `decides`), `starter` the session that started its work, by its link. */
  discardNotYours: (ws: string, starter: string | false | undefined) =>
    `Workspace ${ws} is not yours to let go of: ${starter ? `${starter} started its work and can still decide it` : "its work is not of your project"}. Nothing was deleted.`,
  /** The two ways out of a held workspace, as `stop_delegate` names them. */
  holdWays: (ws: string, copy?: FolderCopy) =>
    `It is yours to decide: continue it (handoff to it, or delegate(..., workspace: "${ws}"): either continues its own session), or clear it (discard_workspace with workspace: "${ws}"), which saves that work to a carry in ~/.cawco/carries on its machine and ${workWords.removes(copy)}.`,
  /** `stop_delegate`'s word on a stopped item's workspace that holds nothing that is nowhere else. */
  stopRetires: (ws: string) =>
    `Its workspace ${ws} holds nothing that is nowhere else, so it retires once its session ends; a handoff to it cuts it again where it was.`,
  /** `stop_delegate`'s word when what the workspace holds could not be read as it stopped. */
  stopUnread: (ws: string, error: string) =>
    `What its workspace ${ws} holds could not be read now (${error}): if it holds work that is nowhere else it is held as its session ends, and you are told then.`,
  /** The hub's log line for a settle whose close failed (hub workspaces.ts `settle`): `reason` its machine's words. */
  notRetired: (reason: string) => `not retired: ${reason}`,
  /** What follows {@link workWords.notRetired} in that line: when the sweep tries it again. */
  retriedIn: (minutes: number) =>
    `Tried again in ${minutes} min, then less often.`,
  /** What keeps a workspace whose work is over: `session`, by its link, whose own work is in its clone. */
  guestHold: (session: string) => `${session} works in it`,
  /** The word to the session that started a workspace's work, as another session is all that keeps it: `title` its latest item's. */
  guestNotice: (ws: string, title: string, machine: string, session: string) =>
    `Workspace ${ws} of “${title}” on ${machine} is kept though its work is over: ${session} works in it. It goes by itself once that session is deleted; there is nothing for you to do.`,
  guestHeadline: (ws: string) =>
    `Workspace ${ws} is kept: another session works in it.`,
  /** An archive or discard refused while `session` works there. */
  guestStops: (ws: string, session: string) =>
    `Workspace ${ws} has another session working in it: ${session}. Nothing was deleted. Once that session is deleted, archive the workspace.`,
  /** The hub's log line once a settle has failed `count` times in a row: said once, as its notice goes. */
  stillNotRetired: (count: number, reason: string) =>
    `still not retired after ${count} tries, so its session is told: ${reason}`,
  /** The notice to the session that started its work once its retirement keeps failing: `title` its latest item's. */
  notRetiredNotice: (
    ws: string,
    title: string,
    machine: string,
    count: number,
    reason: string
  ) =>
    `Workspace ${ws} of “${title}” on ${machine} could not be retired ${count} times in a row, and stays as it is: ${reason} CawCo tries again less often, up to once an hour, and does not tell you again. Archive or discard it (discard_workspace with workspace: "${ws}") once the cause is fixed.`,
  /** That notice's headline. */
  notRetiredHeadline: (ws: string) => `Workspace ${ws} could not be retired.`,
  /**
   * {@link workWords.notRetiredNotice} as the person reads it in Needs you,
   * when no session that started its work takes input (hub server.ts
   * `tellOfHousekeeping`): it stands until the workspace retires.
   */
  notRetiredYours: (
    ws: string,
    title: string,
    machine: string,
    count: number,
    reason: string
  ) =>
    `Couldn’t remove workspace ${ws} (“${title}” on ${machine}) after ${count} tries: ${reason}. Retrying hourly.`,
  /**
   * That a landing of workspace `ws` stopped part way in the person's
   * `folder`: the notice to the session its work is for. `kept`, where the
   * folder's own versions are (core words/folder-conflict.ts `keptOfStopped`), "" for
   * none.
   */
  landingCutNotice: ({
    folder,
    kept,
    machine,
    title,
    ws,
  }: {
    folder: string;
    kept: string;
    machine: string;
    title: string;
    ws: string;
  }) =>
    `Only part of “${title}” may be in ${folder} on ${machine}: its landing there was cut off.${kept && ` ${kept}`} Going on with workspace ${ws} finishes it (delegate with workspace: "${ws}"). It is kept until then. Clearing it instead (discard_workspace with workspace: "${ws}") saves its files to a carry and leaves ${folder} as it is now.`,
  /** What an item that ended with its landing in `folder` begun and not finished says after why it ended; its workspace's own notice follows ({@link landingCutNotice}). */
  landingCutEnd: (ws: string, folder: string) =>
    `Its landing in ${folder} had begun and is not finished, so part of it may stand there. Going on with workspace ${ws} finishes it.`,
  /** That notice's headline. */
  landingCutHeadline: (ws: string, folder: string) =>
    `The landing of workspace ${ws} in ${folder} was cut off: going on with it finishes it.`,
  /** The same to the person, in Needs you, when no session hears it. */
  landingCutTitle: (title: string) => `“${title}” landed only in part`,
  /** What a new session is asked from such a notice, in the notice's words, where its session is deleted. */
  takeOn: (title: string, body: string) =>
    `Take care of this for me. ${title.replace(SENTENCE_END, "")}. ${body}`,
  /** What the press that opens that session does, as a screen reader says it. */
  takeOnLabel: (title: string) => `Open New Session for ${title}`,
  /** Its words hold whether its session is there or deleted: the notice stands past that. */
  landingCutYours: ({
    folder,
    kept,
    machine,
    ws,
  }: {
    folder: string;
    kept: string;
    machine: string;
    ws: string;
  }) =>
    `Some of its changes may be missing from ${folder} on ${machine}.${kept && ` ${kept}`} Ask an agent to go on with workspace ${ws} to finish landing it.`,
  /**
   * `discard_workspace` refused (hub work-items.ts `discardFor`) while what
   * the workspace serves waits on the person: `ws` its handle, `links` each
   * waiting artifact by its link. The words name each, then the session's
   * two ways forward: hand it up again from another workspace, or ask the
   * person to decide by calling discard_workspace again with `ask: true`
   * and a `reason`, which waits on his approval and, approved, discards it
   * anyway.
   */
  servesWaiting: (ws: string, links: readonly string[]) =>
    links.length === 1
      ? `Workspace ${ws} was not discarded: ${links[0]} still waits on the person. Hand it up again from a workspace that runs (artifact_create under the same name, from your own or a delegate's) and discard this one again; or call discard_workspace again with ask: true and a reason, and the person decides: approved, the workspace is discarded anyway.`
      : `Workspace ${ws} was not discarded: ${links.join(", ")} still wait on the person. Hand each up again from a workspace that runs (artifact_create under the same name, from your own or a delegate's) and discard this one again; or call discard_workspace again with ask: true and a reason, and the person decides: approved, the workspace is discarded anyway.`,
  /**
   * A workspace's archive asked by the person (`POST
   * /api/workspaces/:id/archive`, the dashboard and the app) and refused
   * because he didn't confirm what still waits on him: `ws`, `links` as
   * above. The dashboard's confirm names them first and sends the archive
   * confirmed, so this reaches a client that doesn't.
   */
  servesWaitingConfirm: (ws: string, links: readonly string[]) =>
    links.length === 1
      ? `Workspace ${ws} was not archived: ${links[0]} still waits on you there, and goes with it. Confirm to archive it anyway.`
      : `Workspace ${ws} was not archived: ${links.join(", ")} still wait on you there, and go with it. Confirm to archive it anyway.`,
  /**
   * The line an approval of `discard_workspace` shows the person (its ask's
   * `waiting`, hub server.ts): what still waits on him there, `links` each
   * by its link.
   */
  discardAskWaiting: (links: readonly string[]) =>
    links.length === 1
      ? `${links[0]} still waits on you and goes with the workspace.`
      : `${links.join(", ")} still wait on you and go with the workspace.`,
  /**
   * `discard_workspace` with `ask: true` and no `reason`, refused before
   * anything is asked: the person reads the reason first on the approval.
   */
  discardAskReason:
    "discard_workspace with ask: true needs a `reason`: one sentence on why, for which task. The person reads it on the approval; nothing was asked.",
  /** The hub's log line as a settle ends what an ended item's awake sessions left running (hub workspaces.ts `endLeftWork`). */
  workEnding: (sessions: readonly string[], hold: string) =>
    `its items have all ended, so what ${sessions.length === 1 ? `its session ${sessions[0]}` : `its sessions ${sessions.join(", ")}`} left running there ends; not retired while ${hold}`,
  /** The hub's log line for that end, failed: `reason` its machine's words. */
  workNotEnded: (reason: string) =>
    `what its ended items' sessions left running there was not ended: ${reason}`,
  /** The agent's log line for what a session left running in its workspace, ended as it was interrupted, stopped, or its items finished (agent session.ts `#endWork`). */
  workEnded: (
    instanceId: string,
    why: string,
    ended: readonly number[],
    left: readonly number[]
  ) =>
    `${instanceId}: ${why}, so what it left running in its workspace ended: pid ${ended.join(", ")}${left.length > 0 ? `; pid ${left.join(", ")} still ran after SIGKILL` : ""}`,
  /** `stop_delegate`'s word on a stopped item whose workspace is gone. */
  stopGone: (ws: string) =>
    `Its workspace ${ws} is gone or archived: nothing is held.`,
  /** What a session a stop is walking hears when it calls finish_item: its files are copied as its workspace closes, and what it handed in goes with the stop's report (hub work-items.ts `finishable`). */
  stoppingFinish: (hasProject: boolean) =>
    `This session is being stopped, so nothing is landed. ${hasProject ? "This report and what is in $TMPDIR/outputs/ are kept for your parent." : "This report is kept for your parent."} There is nothing left to do: end your turn.`,
  /** What a session a stop is walking hears when it starts more work (hub tree-stops.ts). */
  stoppingRefused:
    "This session is being stopped: every delegate under it ends first, then it does. Nothing new starts meanwhile. End your turn.",
  /** Who stopped an item again whose stop's end a new start took back, when its first stopper was not kept (hub tree-stops.ts `look`). */
  stopTakenBack:
    "its stop's end was taken back by a new start while its item was held",
  /** `stop_delegate`'s answer: the stop walks `label`'s tree, `under` sessions below it (hub tree-stops.ts). */
  stopAsked: (label: string, under: number) =>
    under === 0
      ? `Stopping your delegate ${label}: its item is cancelled, and a later handoff reopens it. Its report comes once its machine confirms its session ended.`
      : `Stopping your delegate ${label} and the ${under === 1 ? "delegate" : `${under} delegates`} under it: each ends before the session that started it, ${label} last. Its item is cancelled, and a later handoff reopens it. Its report, with how each one ended, comes once its machine confirms every end.`,
  /** The headline of a stopped item's report (hub tree-stops.ts). */
  stoppedHeadline: (title: string, under: number) =>
    under === 0
      ? `${title} was stopped; its session ended.`
      : `${title} was stopped after the ${under === 1 ? "delegate" : `${under} delegates`} under it ended.`,
  /** Who asked a stop, as a stopped item's report says it. */
  stoppedBy: (who: string) => `Stopped by ${who}.`,
  /** The heading over a stopped item's delegates and how each ended. */
  stoppedDelegates: "How each delegate under it ended:",
  /**
   * A work item whose session sat in its provider's retry until its
   * deadline for that (hub provider-retries.ts): the provider's words, the
   * deadline, and when the provider said it would try again, if it said.
   */
  providerRetryEnded: (message: string, deadline: string, next?: string) =>
    `Its provider refused the turn and kept retrying ("${message}"), so the item ended at its deadline for a provider's retry, ${deadline}${next ? `: the provider's next attempt was at ${next}, past it` : ""}. Delegate the work again once the provider answers.`,
  /** What a session is told once its provider may answer again, after a turn the provider failed on its own side (hub provider-retries.ts): the provider's words. */
  providerAgain: (message: string) =>
    `Your provider failed your last turn on its own side ("${message}"), so it stopped there. Carry on from where it stopped.`,
  /** The agent's log line on what a dead harness process left running and it ended (agent left-running.ts), before the processes it names. */
  leftRunningEnded:
    "its harness process died, so what it left running was ended",
  /** Beside a process of that line that had ended before the agent came to it. */
  leftRunningGoneFirst: "it had ended already",
  /** The keeper's log line once a child of its ended, before the processes it names (sessiond server.ts `#sweep`). */
  leftRunningSwept: "it ended, so what it left running is told to end",
  /** The keeper's log line as commands of a child go on without it, before the processes it names (sessiond server.ts `#keep`). */
  leftRunningKept: "what it runs is held for itself from now",
  /**
   * A command a crash cut (hub server.ts, core `CutCommand`): the command,
   * as it was asked, and what it had printed by then; `output` undefined
   * when its harness keeps no output of a running command.
   */
  commandInterrupted: (command: string, output: string | undefined) => {
    const cut = `The command \`${command}\` was interrupted when its process went`;
    if (output === undefined) {
      return `${cut}; its harness keeps no output of a running command, so what it printed was not kept.`;
    }
    return `${cut}; it had printed ${output.trim() ? `this before it was cut:\n\`\`\`\n${output.trimEnd()}\n\`\`\`` : "nothing yet."}`;
  },
};
