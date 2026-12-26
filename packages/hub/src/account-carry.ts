import type { Account } from "@cawco/core/accounts";
import { accountNameAmong, CLAUDE_PROVIDER } from "@cawco/core/accounts";
import {
  CONTROL_FORGET_ACCOUNT,
  CONTROL_FORGET_CODEX_LOGIN,
  CONTROL_FORGET_PROVIDER_ACCOUNT,
} from "@cawco/core/accounts/controls";
import { lookUntil } from "@cawco/core/effect/poll";
import { CODEX } from "@cawco/core/harness/codex";
import { type HarnessKind, harnessName } from "@cawco/core/harness/kinds";
import { APART_SIGNIN_HARNESSES, traitsOf } from "@cawco/core/harness/traits";
import type {
  CarrySessionOutcome,
  CarrySessionRequest,
  EndedTask,
  MoveEnded,
} from "@cawco/core/session/controls";
import {
  CONTROL_CARRY_SESSIONS,
  CONTROL_GET_SESSION_INFO,
  CONTROL_SLEEP,
  CONTROL_WORK_IN_FLIGHT,
} from "@cawco/core/session/controls";
import type { WorkKept } from "@cawco/core/session-messages";
import { noticeWords } from "@cawco/core/words/notices";
import { workWords } from "@cawco/core/words/work";
import { Effect, type Fiber } from "effect";
import { ElysiaStatus } from "elysia";
import type { ClosureContext } from "./closure-context";
import type { AccountLeave } from "./db/accounts";
import { MOVE_ENDED_ORIGIN } from "./hub-words";
import type { HeldWork, Kept } from "./limit-decision";
import type { createSends } from "./sends";
import { sessionWord } from "./session-word";
import { unreachable } from "./unreachable";

/**
 * A machine's word on one carry, or the hub's when the call to the machine
 * itself failed (`machine`: away, timed out, refused whole), which says
 * nothing of the account it was to carry into.
 */
type CarryOutcome =
  CarrySessionOutcome | { error: string; machine: true; state: "failed" };

export type AccountCarryContext = Pick<
  ClosureContext,
  | "MOVE_TICK_MS"
  | "awayWords"
  | "db"
  | "keepCodexLeave"
  | "launchInFlight"
  | "lifetime"
  | "machineCalls"
  | "machineName"
  | "mayRun"
  | "noteCodexSignin"
  | "owedCarries"
  | "owedMoves"
  | "pendingCodexLeaves"
  | "publishStalls"
  | "publishUsage"
  | "registry"
  | "reportedMachinePath"
  | "sessionName"
  | "signinsFor"
  | "silentWords"
> &
  Pick<ReturnType<typeof createSends>, "deliverSend">;

export const createAccountCarry = (ctx: AccountCarryContext) => {
  /**
   * `instanceId` is placed on an account: whatever left it on none
   * (`strandedStall`) is over.
   */
  const unstrand = (instanceId: string): void => {
    if (ctx.db.accounts.unstrand(instanceId)) {
      ctx.publishStalls();
    }
  };
  /** `instanceId`'s row names `accountId` from now on ({@link unstrand} when it is one). */
  const onAccount = (instanceId: string, accountId: string | null): void => {
    ctx.db.patchInstance(instanceId, { accountId });
    if (accountId) {
      unstrand(instanceId);
    }
  };

  /**
   * Those of `rows` whose move, which ends their process, waits for work of
   * theirs (core `CONTROL_WORK_IN_FLIGHT`): the ones no conversation is carried
   * for, as a carry answers for its own. `work` says for which: all they left
   * running, or what can't go on without the process. One whose machine
   * doesn't say stays where it is.
   */
  const heldByWork = async (
    machineId: string,
    rows: readonly { harness: HarnessKind; id: string }[],
    work: Exclude<HeldWork, "ends">
  ): Promise<Map<string, Kept>> => {
    const looks = await Promise.all(
      rows
        .filter((row) => !traitsOf(row.harness).accountStore)
        .map(async (row): Promise<[string, Kept] | undefined> => {
          const answer = await ctx.machineCalls.callAgent(
            machineId,
            CONTROL_WORK_IN_FLIGHT,
            [work === "runs-on"],
            row.harness,
            row.id
          );
          switch (answer.kind) {
            case "unanswered":
              return [
                row.id,
                { running: false, why: ctx.awayWords(machineId, answer) },
              ];
            case "answered": {
              // Refused: no process of it there, so nothing it holds.
              const held = answer.value.ok ? answer.value.result : undefined;
              return held
                ? [
                    row.id,
                    {
                      later: held.why,
                      running: true,
                      why: `${held.why}, which ends when the session changes its account`,
                    },
                  ]
                : undefined;
            }
            default:
              throw unreachable(answer);
          }
        })
    );
    return new Map(looks.filter((look) => look !== undefined));
  };

  /**
   * Puts `rows`, all on `machineId`, on `accountId` (null: on none). Where
   * each account keeps its own store of conversations (descriptor
   * `accountStore`: Claude Code, Antigravity), each one's machine carries it there first
   * ({@link CONTROL_CARRY_SESSIONS}) and its row says the new account only
   * once the machine answers that it all is: a reader with the row reads
   * that one dir. `stop` ends a session's process first when it is between
   * turns (no turn running, no ask parked, no send unread, no background
   * task), for a move that
   * relaunches it with its conversation; one with a turn, an ask or a send is
   * kept `running`, and its move waits for its next turn's end. Without
   * `stop`, a session whose process runs stays where it is.
   *
   * WHAT IT LEFT RUNNING IS NEVER ENDED FOR A REASON OF THE HUB'S. `work`
   * says what becomes of it, the one rule for every move:
   * - `waits`: nobody needs the session yet (a move ahead of a limit). It
   *   makes no model calls while it waits on its own command, so it stays
   *   until that ends.
   * - `runs-on`: it is needed (its turn was refused, it was sent something, a
   *   person asked the move). What can go on without its process does, and
   *   the session is told of each as it starts there (agent kept-jobs.ts,
   *   {@link tellEndedByMove}); what can't keeps the move waiting until it
   *   ends, however long that is.
   * - `ends`: a person waits on it, or asked the move again, having been told
   *   what can't go on: that ends with the move, and the session is told.
   *
   * A row with no conversation yet, or of a harness
   * that reads it on any account, has nothing to carry, and its machine is
   * asked for the work alone ({@link heldByWork}). Answers the rows that moved,
   * what each move ended, and why each other did not.
   */
  const moveRowsToAccount = async (
    machineId: string,
    rows: readonly {
      harness: HarnessKind;
      id: string;
      sessionId?: string | null;
    }[],
    accountId: string | null,
    stop = false,
    work: HeldWork = "waits"
  ): Promise<{
    ended: Map<string, MoveEnded>;
    kept: Map<string, Kept>;
    moved: string[];
  }> => {
    const requests: CarrySessionRequest[] = rows.flatMap((row) =>
      traitsOf(row.harness).accountStore && row.sessionId
        ? [
            {
              harness: row.harness,
              instanceId: row.id,
              sessionId: row.sessionId,
              accountId,
              ...(stop ? { stop: true } : {}),
              ...(stop && work !== "waits" ? { needed: true as const } : {}),
              ...(stop && work === "ends" ? { endLater: true as const } : {}),
            },
          ]
        : []
    );
    const [outcomes, waiting] = await Promise.all([
      askCarry(machineId, requests),
      stop && work !== "ends"
        ? heldByWork(machineId, rows, work)
        : new Map<string, Kept>(),
    ]);
    // Each caller says what became of a row left where it was, and what
    // happens next: only it knows.
    const kept = new Map<string, Kept>();
    const ended = new Map<string, MoveEnded>();
    const moved: string[] = [];
    for (const row of rows) {
      const outcome = outcomes.get(row.id);
      const why = requests.some((one) => one.instanceId === row.id)
        ? keptBecause(machineId, row.harness, outcome)
        : waiting.get(row.id);
      if (why) {
        kept.set(row.id, why);
        continue;
      }
      if (outcome?.state === "carried") {
        keepEnded(row.id, outcome.ended, ended);
      }
      onAccount(row.id, accountId);
      moved.push(row.id);
    }
    return { moved, kept, ended };
  };

  /**
   * A carried move's word on what it ended with `instanceId`'s process,
   * kept (db `move_endings`) for its next launch to tell
   * ({@link tellEndedByMove}); what the hub kept of its background tasks is
   * the move's to tell now, never a cut's too (`tellCutTasks`).
   */
  const keepEnded = (
    instanceId: string,
    what: MoveEnded | undefined,
    into: Map<string, MoveEnded>
  ): void => {
    ctx.db.sessionTasks.clear(instanceId);
    if (what) {
      ctx.db.moveEndings.put(instanceId, what);
      into.set(instanceId, what);
    }
  };

  /**
   * Tells `row`, launched, what became of the background tasks its last
   * process ran (db `move_endings`, kept from the machine's word across a
   * hub restart, taken here once): those that went on without it, each with
   * its pid and its output's file ({@link keepWork}), and those a move ended,
   * each with the last of its output. Its
   * first turn there reads it, so the session starts again only what it still
   * needs: a quiet note, unless its cache is warm or it was waiting on that
   * work or holds a live work item (hub-words.ts, `move-ended`), and the
   * carry-on that goes with it reads it in its turn. Every launch asks
   * ({@link resumeSpawn}): the one after the move, or, when that never came
   * up, the next.
   */
  const tellEndedByMove = (row: {
    harness: HarnessKind;
    id: string;
    machineId: string;
  }): void => {
    const ended = ctx.db.moveEndings.take(row.id);
    if (!ended) {
      return;
    }
    const { kept, tasks } = ended;
    const sent = ctx.deliverSend(
      sessionWord(
        row,
        [
          ...(kept
            ? [
                workWords.keptRunning(
                  kept.how,
                  harnessName(row.harness),
                  kept.commands
                ),
              ]
            : []),
          ...(tasks.length > 0 ? [endedByMoveWords(row.harness, ended)] : []),
        ].join("\n\n"),
        {
          kind: "system",
          name: MOVE_ENDED_ORIGIN,
          line: kept
            ? noticeWords.workRunsOn(kept.commands.length, tasks.length)
            : noticeWords.movedEnded(tasks.length),
        }
      )
    );
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[account-carry] the note of what its last process ran was not sent: ${sent.response.detail}`
      );
    }
  };

  /**
   * Commands of session `instanceId` go on without its process, which its
   * machine is ending (core `WORK_KEPT`): none is one its end cut
   * (cut-turns.ts `tellCutTasks`). A move's next start tells it of each; one
   * started again, or that another session went on as, has its start sent
   * already, and what it is sent now waits behind that.
   */
  const keepWork = (
    machineId: string,
    instanceId: string,
    kept: WorkKept | undefined
  ): void => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!(row?.machineId === machineId && kept && kept.commands.length > 0)) {
      return;
    }
    console.info(
      `[work] ${ctx.sessionName(row)}'s process ends (${kept.how}) and ${kept.commands.length} command(s) it left running go on: ${kept.commands.map((one) => `${one.taskId} (pid ${one.pid})`).join(", ")}`
    );
    ctx.db.sessionTasks.drop(
      instanceId,
      kept.commands.map((one) => one.taskId)
    );
    ctx.db.moveEndings.put(instanceId, { kept, tasks: [] });
    if (kept.how !== "moved") {
      tellEndedByMove(row);
    }
  };

  /**
   * What happens next to a move a carry left where it was ({@link keptBecause}):
   * held by work that can't go on without its process, it goes when that
   * ends, or now when a person asks it again; held by a turn, at that turn's end;
   * otherwise it is dropped.
   */
  const keptNextWords = (why: Kept, toName: string): string => {
    if (why.later) {
      return `It moves when that work ends. Ask for the move again to end that work and go now; the session is told on ${toName} what ended.`;
    }
    return why.running
      ? "It moves when its next turn ends."
      : "The move is dropped; it stays where it is until it is moved again.";
  };

  /** An ended task's output line: the last of it, or that its read went unanswered, apart from one there was none to read. */
  const endedTaskOutputWords = (task: MoveEnded["tasks"][number]): string => {
    if (task.output) {
      return `  The last of its output:\n${task.output
        .split("\n")
        .map((line) => `    ${line}`)
        .join("\n")}`;
    }
    if (task.outputUnread) {
      return `  Its output was asked for and didn't come within ${Math.ceil(task.outputUnread.after / 1000)} s, so the last of it isn't here.`;
    }
    return "  Its output couldn't be read.";
  };

  /**
   * The words a session reads on its new account about what its move ended
   * ({@link tellEndedByMove}): each background task by its id, kind and
   * description with its output line ({@link endedTaskOutputWords}).
   */
  const endedByMoveWords = (harness: HarnessKind, ended: MoveEnded): string =>
    [
      `Your last process was ended to move you, to another account or with your folder, and this could not go on without it; ${harnessName(harness)} doesn't bring it back when it resumes a session. ${workWords.interrupted}`,
      ...ended.tasks.map((task) =>
        [
          `- Background task ${task.taskId} (${task.type}): ${task.description}.`,
          endedTaskOutputWords(task),
        ].join("\n")
      ),
      "Start again whatever you still need, then carry on.",
    ].join("\n");

  /**
   * The words a session reads of the background tasks its process took with
   * it (`tellCutTasks`): what cut them, each task by its id, kind and
   * description with its output line ({@link endedTaskOutputWords}),
   * interrupted with its outcome unknown.
   */
  const cutTasksWords = (
    how: string,
    cut: readonly EndedTask[],
    harness: string
  ): string =>
    [
      `${how}, which ended ${cut.length === 1 ? "the background task" : `the ${cut.length} background tasks`} it was running; ${harness} doesn't bring them back. ${workWords.interrupted}`,
      ...cut.map((task) =>
        [
          `- Background task ${task.taskId} (${task.type}): ${task.description}.`,
          endedTaskOutputWords(task),
        ].join("\n")
      ),
      "Start again whatever you still need, then carry on.",
    ].join("\n");

  /** Why a carry left a row's data where it was ({@link moveRowsToAccount}); undefined when it is all in the new dir. */
  const keptBecause = (
    machineId: string,
    harness: HarnessKind,
    outcome: CarryOutcome | undefined
  ): Kept | undefined => {
    const name = harnessName(harness);
    if (!outcome) {
      return {
        running: false,
        why: `${ctx.machineName(machineId)} didn't say whether it copied the conversation`,
      };
    }
    if (outcome.state === "carried") {
      return;
    }
    if (outcome.state === "live" && outcome.later) {
      return {
        later: outcome.why,
        running: true,
        why: `${outcome.why}, which can't go on without the session's process, and ${name} doesn't bring it back when it resumes`,
      };
    }
    return outcome.state === "live"
      ? {
          running: true,
          why: `its ${name} process is busy (${outcome.why}), and a conversation isn't copied while the process writing it runs`,
        }
      : {
          running: false,
          // The machine's own copy into the new account's dir failed, not the
          // call to it, nor another carry of the same conversation (a clash,
          // which passes: the same target is tried at the next look): another
          // account may take it.
          ...("machine" in outcome || outcome.clash
            ? {}
            : { target: true as const }),
          why: `copying its conversation on ${ctx.machineName(machineId)} failed: ${outcome.error}`,
        };
  };

  /** An account as a line names it, whatever harness the line is about: its email (or the name a person gave it); none is the machine's own sign-in. */
  const accountWords = (accountId: string | null | undefined): string => {
    if (!accountId) {
      return "the machine's own sign-in";
    }
    const account = ctx.db.accounts.get(accountId);
    return account
      ? accountNameAmong(account, ctx.db.accounts.list())
      : "an account this hub no longer has";
  };

  /** The machine's word on each carry asked of it; one it never gave is a failure with its reason. */
  const askCarry = async (
    machineId: string,
    requests: CarrySessionRequest[]
  ): Promise<Map<string, CarryOutcome>> => {
    if (requests.length === 0) {
      return new Map();
    }
    const answer = await ctx.machineCalls.callAgent(
      machineId,
      CONTROL_CARRY_SESSIONS,
      [requests]
    );
    // Unanswered or refused, every row stays where it is (moveRowsToAccount
    // `kept`), with why in the outcome's words.
    const none = (error: string) =>
      new Map(
        requests.map((one) => [
          one.instanceId,
          { state: "failed", error, machine: true } as const,
        ])
      );
    switch (answer.kind) {
      case "unanswered":
        return none(ctx.awayWords(machineId, answer));
      case "answered":
        if (!answer.value.ok) {
          return none(
            answer.value.error ?? `${ctx.machineName(machineId)} gave no reason`
          );
        }
        return new Map(Object.entries(answer.value.result));
      default:
        throw unreachable(answer);
    }
  };

  /**
   * Every Claude session with a conversation on `machineId`, with the
   * account its row runs on, for the machine to carry into that account's
   * dir as its agent starts ({@link RegisterAckPayload.sessions}). Rows that
   * share one conversation and disagree on its account are left out: their
   * data cannot be in both dirs. So is one whose row owes a move to another
   * account ({@link owedMoves}): the move carries it, behind this
   * ack (`takeUpMovesOn`), and a machine refuses a carry of a
   * conversation another carry is moving, so the sweep's would drop the
   * move (2026-10-21, a sleeping session moved while its machine was away).
   */
  const claudeSessionsOn = (machineId: string): CarrySessionRequest[] => {
    const bySession = new Map<string, CarrySessionRequest | null>();
    // The moves owed, read once: one read per conversation held the hub's
    // thread 63 ms for a machine's 2,277 at its register (hub-restart-load).
    const owed = new Map(ctx.owedMoves.list());
    for (const row of ctx.db.claudeConversationsOn(machineId)) {
      if (owed.get(row.id)?.to !== undefined) {
        bySession.set(row.sessionId, null);
        continue;
      }
      const accountId = row.accountId ?? null;
      const seen = bySession.get(row.sessionId);
      if (seen === undefined) {
        bySession.set(row.sessionId, {
          instanceId: row.id,
          sessionId: row.sessionId,
          accountId,
        });
      } else if (seen && seen.accountId !== accountId) {
        console.warn(
          `[accounts] ${ctx.sessionName(row)}'s conversation is claimed by sessions on ${accountWords(seen.accountId)} and on ${accountWords(accountId)}, so it is left where it is on ${ctx.machineName(machineId)}: it can't be in both accounts' stores. Moving one of those sessions to the other's account settles it.`
        );
        bySession.set(row.sessionId, null);
      }
    }
    return [...bySession.values()].filter(
      (one): one is CarrySessionRequest => one !== null
    );
  };

  /**
   * A row from before `cwd` was pinned to the launch directory may hold a
   * folder its CLI wandered into. Its conversation names where it started —
   * Claude keeps the first cwd it saw, OpenCode and pi the session's own
   * directory — so its machine is asked once, at register, before anything of
   * it is restored. A machine that cannot answer is asked again at its next.
   */
  const readLaunchDirs = async (machineId: string): Promise<void> => {
    const rows = ctx.db.unreadLaunchDirs(machineId);
    for (let at = 0; at < rows.length; at += 8) {
      await Promise.all(
        rows.slice(at, at + 8).map(async (row) => {
          // Asked at register, by the hub itself: the hub holds the read.
          const answer = await ctx.machineCalls.readStoppable(
            machineId,
            CONTROL_GET_SESSION_INFO,
            [row.sessionId],
            {
              caller: "a session's launch dir",
              harness: row.harness,
              signal: ctx.lifetime.signal,
            }
          );
          // Unanswered or refused: the launch dir stays unread (nothing is
          // written), and the machine is asked again at its next register.
          switch (answer.kind) {
            case "unanswered":
              return;
            case "answered":
              if (!answer.value.ok) {
                return;
              }
              break;
            default:
              throw unreachable(answer);
          }
          const info = answer.value.result;
          ctx.db.settleLaunchDir(
            row.id,
            info?.cwd ? ctx.reportedMachinePath(machineId, info.cwd) : undefined
          );
        })
      );
    }
  };

  /**
   * An account removed while a machine was signing it in: that machine
   * forgets the dir (and login) it just made for it, as removing the account
   * would have, and the caller is told why in a sentence.
   */
  /** Has `machineId` forget an account's store: a Claude dir through Claude Code, any other through the agent. */
  /**
   * Signs `account` out of a machine and drops its store there. A Claude
   * account's dir carries each session that ran there out first: into
   * `into`'s dir when it is joined into that account, else into the dir of a
   * session on no account, which is what those rows then say
   * ({@link rowsLeave}).
   */
  const forgetOn = (
    account: Pick<Account, "id" | "provider">,
    machineId: string,
    into: string | null = null
  ) =>
    account.provider === CLAUDE_PROVIDER
      ? ctx.machineCalls.callAgent(
          machineId,
          CONTROL_FORGET_ACCOUNT,
          [account.id, into],
          "claude"
        )
      : ctx.machineCalls.callAgent(machineId, CONTROL_FORGET_PROVIDER_ACCOUNT, [
          account.id,
        ]);

  /**
   * {@link forgetOn} on each of `machineIds`, one at a time: the machines
   * that refused and why, in words (`failed`), the ones that did not answer in time, in words
   * (`silent`), and those not connected, which forget it when they next
   * connect (`later`).
   */
  const signOutEverywhere = async (
    account: Account,
    machineIds: string[]
  ): Promise<{ failed: string[]; later: string[]; silent: string[] }> => {
    const failed: string[] = [];
    const silent: string[] = [];
    const later: string[] = [];
    for (const machineId of machineIds) {
      const answer = await forgetOn(account, machineId);
      switch (answer.kind) {
        case "unanswered":
          if (answer.reason === "dead") {
            later.push(ctx.machineName(machineId));
          } else {
            silent.push(ctx.silentWords(machineId, answer));
          }
          break;
        case "answered":
          if (!answer.value.ok) {
            failed.push(
              `${ctx.machineName(machineId)} did not sign it out: ${answer.value.error ?? "it gave no reason"}`
            );
          }
          break;
        default:
          throw unreachable(answer);
      }
    }
    return { failed, silent, later };
  };

  /**
   * The rows on an account that is gone (from every machine, or from
   * `machines` alone) name the account it joined, else none. No
   * conversation goes with the account: its machine moves each one it holds
   * out before its folder goes, to where that harness's next start finds it
   * ({@link forgetOn}; agent accounts.ts `removeAccountDir`,
   * provider-accounts.ts `carryOutOpencode`). Every row, however long ago it
   * last ran: one a person wakes a month on starts where its data is. A
   * machine that was away moves them out when it next connects (its account
   * sweep, then the carry of every session into its row's dir).
   */
  const rowsLeave = (
    accountId: string,
    into: string | null,
    machines?: readonly string[],
    /** `at-rest`: only rows whose process is gone ({@link processMayRun}); a running one reads the store until its machine signs it out. */
    which: "all" | "at-rest" = "all",
    /** The rows that ran on the store that went ({@link outOfStore}); absent: every one. */
    of?: (row: { harness: HarnessKind }) => boolean
  ): void => {
    const rows = ctx.db
      .instancesOnAccount(accountId)
      .filter(
        (row) =>
          (machines === undefined || machines.includes(row.machineId)) &&
          (which === "all" || !processMayRun(row)) &&
          (of === undefined || of(row))
      );
    for (const row of rows) {
      ctx.db.patchInstance(row.id, { accountId: into });
    }
    if (rows.length > 0) {
      const where = machines
        ? machines.map(ctx.machineName).join(", ")
        : "every machine";
      const one = rows.length === 1;
      console.log(
        `[accounts] ${rows.length} session${one ? "" : "s"} that ran on ${accountWords(accountId)} ${one ? "names" : "name"} ${into ? accountWords(into) : "no account"} now, as it left ${where}. ${into ? "Each one's next start runs there." : "Where each one goes on is settled as it next starts."}`
      );
    }
  };

  /**
   * Which of `accountId`'s rows on `machineId` ran on the store its sign-out
   * there takes away. A session of a harness whose sign-in is a home of its
   * own (core traits.ts `signsInApart`) runs on the account's home for it,
   * which the machine keeps through that sign-out while the harness is
   * signed in there (agent provider-accounts.ts `removeAccount`, Codex's):
   * while it is, and the account is still the hub's, that harness's
   * sessions are none of that sign-out's. A removed account's go with it,
   * those too.
   */
  const outOfStore = (accountId: string, machineId: string) => {
    const kept = ctx.db.accounts.get(accountId) !== undefined;
    const stays = new Set<HarnessKind>(
      APART_SIGNIN_HARNESSES.filter(
        (harness) =>
          kept &&
          ctx
            .signinsFor(harness)
            .some(
              (one) =>
                one.accountId === accountId && one.machineId === machineId
            )
      )
    );
    return (row: { harness: HarnessKind }): boolean => !stays.has(row.harness);
  };

  /**
   * Whether a process of `row` may be running, or on its way: one an
   * account's store must not be signed out from under ({@link
   * leaveAccounts}). A stopping one too, whose machine has not yet said its
   * process is gone.
   */
  const processMayRun = (row: { id: string; status: string }): boolean =>
    ctx.mayRun(row.status) ||
    row.status === "stopping" ||
    row.status === "moving" ||
    ctx.launchInFlight(row.id) ||
    ctx.owedCarries.has(row.id);

  /**
   * Signs a removed account out of each machine that kept its store because
   * a process there still ran in it ({@link AccountsDb.leaves}), once none
   * does: Claude Code's `claude auth logout` would leave a running process
   * no credential to refresh from (it reads the store again before every
   * refresh), and the store's removal carries every conversation in it out
   * from under the process writing it (agent claude-sessions.ts
   * `carrySessions`: "The caller makes sure no process of a session runs
   * while its data moves"). A process that owes a move goes at its turn's
   * end ({@link oweMoveOff}); one that owes none is put to sleep at rest,
   * as a moved login's are (`sleepMovedFrom`). Then its rows there
   * name no account, as a removal's on a machine with nothing running do. A
   * machine away, or one whose sign-out fails, is asked again at the next
   * tick.
   */
  const leaveAccounts = async (): Promise<void> => {
    for (const leave of ctx.db.accounts.leaves()) {
      if (ctx.registry.agent(leave.machineId)) {
        await leaveOne(leave);
      }
    }
    await leaveCodexHomes();
  };
  /**
   * Signs Codex out of each account's Codex home whose sign-out waited for
   * the Codex sessions there (account-signin.ts `codexLeaving`), once none
   * runs on it: Codex reads its `auth.json` again for every request, so a
   * sign-out under a turn fails that turn. A Codex session still up is put
   * to sleep at rest first, as {@link leaveOne} does; a machine away, or one
   * whose sign-out fails, is asked again at the next tick.
   */
  /** How many Codex sessions each waiting sign-out last waited for, so its row is told when that changes. */
  const codexWaitedFor = new Map<string, number>();
  const leaveCodexHomes = async (): Promise<void> => {
    for (const { accountId, machineId } of ctx.pendingCodexLeaves()) {
      if (!ctx.registry.agent(machineId)) {
        continue;
      }
      const running = ctx.db
        .listInstancesOn(machineId)
        .filter(
          (row) =>
            row.accountId === accountId &&
            row.harness === CODEX.kind &&
            processMayRun(row)
        );
      const waitKey = `${accountId}\u0000${machineId}`;
      if (codexWaitedFor.get(waitKey) !== running.length) {
        codexWaitedFor.set(waitKey, running.length);
        ctx.publishUsage(machineId);
      }
      if (running.length > 0) {
        sleepUnmoved(machineId, running);
        continue;
      }
      const answer = await ctx.machineCalls.callAgent(
        machineId,
        CONTROL_FORGET_CODEX_LOGIN,
        [accountId]
      );
      if (answer.kind !== "answered" || !answer.value.ok) {
        continue;
      }
      ctx.keepCodexLeave(accountId, machineId, false);
      codexWaitedFor.delete(waitKey);
      ctx.noteCodexSignin(accountId, machineId, false);
      console.log(
        `[accounts] ${ctx.machineName(machineId)} signed ${accountId} out for Codex, signed out while a Codex session there still ran on it: none does now.`
      );
      ctx.publishUsage(machineId);
      ctx.publishStalls();
    }
  };
  /** {@link leaveAccounts} on one machine. */
  const leaveOne = async (leave: AccountLeave): Promise<void> => {
    const { accountId, machineId } = leave;
    const of = outOfStore(accountId, machineId);
    const running = ctx.db
      .listInstancesOn(machineId)
      .filter(
        (row) => row.accountId === accountId && of(row) && processMayRun(row)
      );
    if (running.length > 0) {
      sleepUnmoved(machineId, running);
      return;
    }
    const answer = await forgetOn(
      { id: accountId, provider: leave.provider },
      machineId
    );
    if (answer.kind !== "answered" || !answer.value.ok) {
      return;
    }
    ctx.db.accounts.dropLeave(accountId, machineId);
    console.log(
      `[accounts] ${ctx.machineName(machineId)} signed out ${accountId}, which waited for the sessions there that ran on it: none does now.`
    );
    rowsLeave(accountId, null, [machineId], "all", of);
    // A session it left on no account is stopped from now on.
    ctx.publishStalls();
  };
  /**
   * Each of `rows` that owes no move and whose process is up is asked to
   * sleep, which its machine does only at rest ({@link CONTROL_SLEEP}).
   */
  const sleepUnmoved = (
    machineId: string,
    rows: readonly { id: string; status: string }[]
  ): void => {
    for (const row of rows) {
      if (
        ctx.owedMoves.has(row.id) ||
        !ctx.mayRun(row.status) ||
        row.status === "unknown"
      ) {
        continue;
      }
      ctx.lifetime.fork(
        "sleep request",
        ctx.machineCalls.askMachine(
          machineId,
          CONTROL_SLEEP,
          [],
          undefined,
          row.id
        )
      );
    }
  };
  /** The tick that signs removed accounts out, while one is left ({@link tickLeaves}). */
  let leaveTicker: Fiber.Fiber<unknown> | undefined;
  /**
   * Starts the tick that signs removed accounts out where processes kept
   * them ({@link leaveAccounts}): every `MOVE_TICK_MS` after the last pass
   * ended, one pass at a time, the first a tick from now; it stops once
   * none is left. The hub starts it as it starts, since what waits is in its
   * database.
   */
  const tickLeaves = (): void => {
    const pass = Effect.suspend(() => {
      if (
        ctx.db.accounts.leaves().length === 0 &&
        ctx.pendingCodexLeaves().length === 0
      ) {
        return Effect.succeed(true);
      }
      return Effect.tryPromise({
        try: () => leaveAccounts(),
        catch: (error) => error,
      }).pipe(
        Effect.catch((error) => Effect.sync(() => console.error(error))),
        Effect.as(undefined)
      );
    });
    if (leaveTicker !== undefined) {
      return;
    }
    leaveTicker = ctx.lifetime.fork(
      "account carry leaves tick",
      Effect.sleep(ctx.MOVE_TICK_MS).pipe(
        Effect.andThen(lookUntil({ every: ctx.MOVE_TICK_MS }, pass)),
        Effect.ensuring(
          Effect.sync(() => {
            leaveTicker = undefined;
          })
        )
      )
    );
  };

  return {
    unstrand,
    moveRowsToAccount,
    tellEndedByMove,
    keepWork,
    keptNextWords,
    cutTasksWords,
    accountWords,
    claudeSessionsOn,
    readLaunchDirs,
    forgetOn,
    signOutEverywhere,
    rowsLeave,
    outOfStore,
    processMayRun,
    tickLeaves,
  };
};
