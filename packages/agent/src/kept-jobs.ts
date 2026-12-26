/**
 * WHAT A SESSION LEFT RUNNING GOES ON WHEN CAWCO ENDS ITS PROCESS. A move to
 * another account, a sleep and a start again all end a session's harness
 * process, and a keeper ends everything its child started with it. So first
 * the commands the session left running are taken out of that process's tree
 * and held by the keeper for themselves (core sessiond.ts `SessiondKeep`):
 * each is listed there under its own id ({@link jobProcId}), which names its
 * session, until all of it has ended. A 2.5-hour data build was killed 40
 * minutes in when its session moved to another account (2026-12-12).
 *
 * What can go on ({@link KeptJobs.takes}):
 * - a background command its harness prints straight to a file for
 *   ({@link HarnessSession.runsOn}): Claude Code's background Bash. The
 *   file goes on filling, and the session is told the command, its pid and
 *   its file as it starts again ({@link WORK_KEPT}), and when it ends
 *   ({@link WORK_ENDED}), which is what its harness would have done;
 * - what its commands left behind (`nohup`, `setsid`, `&`), which nothing
 *   ever told it the end of.
 *
 * What can't: work that lives in the harness's own process or prints into
 * it (Claude Code's Monitor writes to a socket of its CLI, and dies on its
 * next line once that is gone), and anything held by a keeper of a build
 * from before this. Whoever ends the process decides what becomes of it.
 *
 * NOTHING RUNS THAT NOBODY ANSWERS FOR. A kept command is its session's
 * still: a stop of the session, its work item's end and its session's
 * removal from the hub end it ({@link KeptJobs.end}, {@link
 * KeptJobs.endGone}), an interrupt ends the ones it was waiting on. Each is
 * written down ({@link sessionJobsDir}) before it is held, so the next agent
 * tells its end; one the machine's restart ended is told as ended.
 */
import { randomUUID } from "node:crypto";
import { open, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { waitingWords } from "@cawco/core/binary-updates";
import { lookUntil } from "@cawco/core/effect/poll";
import { type AgentNotice, WORK_ENDED, WORK_KEPT } from "@cawco/core/harness";
import { KEEPER_HARNESSES } from "@cawco/core/harness/traits";
import { isOneOf } from "@cawco/core/one-of";
import { lastOutput, OUTPUT_TAIL_KEPT } from "@cawco/core/output-tail";
import { sessionJobsDir } from "@cawco/core/paths/cawco";
import { commandLine, processLineage } from "@cawco/core/process-identity";
import type { EndedTask } from "@cawco/core/session/controls";
import type { WorkKept } from "@cawco/core/session-messages";
import {
  isDamagedRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { workWords } from "@cawco/core/words/work";
import { z } from "zod";
import { innerPidOf } from "./boundary/processes";
import { every, runPromise } from "./daemon-runtime";
import { reportDamaged } from "./damaged-records";
import type { HarnessSession, Leaving, Takes } from "./harness";
import type { KeeperPool } from "./keepers";
import { leftRoots } from "./leak-watch";
import { jobProcId, parseProcId, procIdFor } from "./proc-id";
import { fromPromise } from "./rejected";

/** How often the kept commands are looked at for one that ended. Ours: what a person waiting on a build doesn't notice. */
const LOOK_MS = 5000;
/** How long a kept command told to end is given before it is killed. Ours: a boundary's own (processes.ts `WORK_GRACE_MS`). */
const END_GRACE_MS = 5000;

const JobSchema = z.object({
  /** The session told of it and that ends it; the new one, once a continuation goes on as it. */
  session: z.string(),
  pid: z.number(),
  /** Its start (core process-identity.ts `ProcessLineage.since`): the agent that reads this may run in another time zone than the one that wrote it. */
  started: z.string(),
  /** The background task its session knows it as; none for what a command left behind, whose end is told to nobody. */
  task: z
    .object({
      command: z.string().optional(),
      description: z.string(),
      output: z.string(),
      taskId: z.string(),
    })
    .optional(),
  /** Its end was told, or is nobody's to hear: a stop asked it. */
  settled: z.literal(true).optional(),
});
type Job = z.infer<typeof JobSchema>;
const FormerSchema = z.array(z.string());

const fileOf = (procId: string): string => join(sessionJobsDir(), procId);

/** Beside the commands: for a session others went on as, those others, whose name what they left running still carries. */
const FORMER = "former-";
const formerFileOf = (session: string): string =>
  join(sessionJobsDir(), `${FORMER}${session}`);

/** The last of what is in `file`, read from its end: a build's output may be gigabytes. */
const tailOf = async (file: string): Promise<string> => {
  const handle = await open(file, "r").catch(() => undefined);
  if (!handle) {
    return "";
  }
  try {
    const { size } = await handle.stat();
    const from = Math.max(0, size - OUTPUT_TAIL_KEPT * 4);
    const { buffer, bytesRead } = await handle.read({
      buffer: Buffer.alloc(size - from),
      position: from,
    });
    return lastOutput(buffer.subarray(0, bytesRead).toString("utf8")).trim();
  } finally {
    await handle.close();
  }
};

/**
 * Whether a session's process is ended outright ({@link HarnessSession.stop}):
 * with background tasks, those that go on are out of its reach, and its
 * keeper tells the shell of each other one to end, which ends its command
 * inside its workspace, and nothing else there.
 */
export const endsOutright = ({ endsTasks, goesOn }: Takes): boolean =>
  endsTasks.length > 0 || goesOn.some((one) => "taskId" in one);

/** Each process of `left`, which a session's commands left behind, as the session is told it ended: by its pid and its command line, read while it runs. */
export const leftAsEnded = (
  left: readonly { pid: number }[]
): Promise<EndedTask[]> =>
  Promise.all(
    left.map(async ({ pid }) => ({
      description: (await commandLine(pid)) ?? "its command could not be read",
      taskId: `pid ${pid}`,
      type: "process",
    }))
  );

export class KeptJobs {
  readonly #keepers: KeeperPool;
  /** CawCo's word to a session, on the wire or owed it (session.ts `#sayToSession`). */
  readonly #say: (session: string, notice: AgentNotice) => void;
  /** Every kept command not yet let go, by its keeper's id. */
  readonly #jobs = new Map<string, Job>();
  /** The sessions that went on as each ({@link FORMER}). */
  readonly #former = new Map<string, string[]>();
  /** The records an earlier agent wrote, read. */
  readonly #read: Promise<void>;

  constructor(
    keepers: KeeperPool,
    say: (session: string, notice: AgentNotice) => void
  ) {
    this.#keepers = keepers;
    this.#say = say;
    this.#read = this.#readAll();
    every(
      "kept commands' look",
      LOOK_MS,
      fromPromise(() => this.#look()),
      (error) =>
        `the commands sessions left running could not be looked at: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  /** Whether anything `session` started goes on without its process. */
  keeps(session: string): boolean {
    return this.#of(session).length > 0;
  }

  /** How many background tasks of `session` go on without its process: each wakes it as it ends. */
  tasksOf(session: string): number {
    return this.#of(session).filter(([, job]) => job.task).length;
  }

  /**
   * What ending the process of `session` (`instanceId`) now takes with it,
   * and what of it can go on ({@link keep}). Nothing for a session no keeper
   * holds a process of (a server's: what its commands run hangs from the
   * server, which stays).
   */
  async takes(instanceId: string, session: HarnessSession): Promise<Takes> {
    if (!isOneOf(KEEPER_HARNESSES, session.harness)) {
      return { endsLeft: [], endsTasks: [], goesOn: [] };
    }
    const holder = await this.#keepers.holding(
      procIdFor(session.harness, instanceId)
    );
    if (!holder) {
      return { endsLeft: [], endsTasks: [], goesOn: [] };
    }
    const held = session.heldForLater().flatMap((hold) => hold.ids);
    const [commands, orphans] = await Promise.all([
      held.length > 0 ? session.runsOn(holder.pid) : [],
      leftRoots(holder, session.shellMark),
    ]);
    // One in a command's own process group goes with that command.
    const left = orphans.filter(
      (row) => !commands.some((command) => command.pid === row.pgid)
    );
    const goesOn: Leaving[] = holder.client.keeps
      ? [
          ...commands,
          ...left.map(({ pid, since, started }) => ({ pid, since, started })),
        ]
      : [];
    const on = new Set(
      goesOn.flatMap((one) => ("taskId" in one ? [one.taskId] : []))
    );
    const endsTasks = held.filter((id) => !on.has(id));
    const ending = [
      ...endsTasks,
      ...(holder.client.keeps ? [] : left.map(({ pid }) => String(pid))),
    ];
    return {
      endsLeft: holder.client.keeps ? [] : await leftAsEnded(left),
      endsTasks,
      goesOn,
      holder,
      ...(session.shellMark === undefined
        ? {}
        : { shellMark: session.shellMark }),
      ...(ending.length > 0
        ? { ends: waitingWords([{ reason: "command", ids: ending }]) }
        : {}),
    };
  }

  /**
   * What `takes` says can go on is held for itself from now, as `to`'s, and
   * its background tasks are told to `to` at its next start (`how`): all of
   * it, or this throws and none is. Its session's process may be ended after.
   * Answers all that goes on, with what a command let go of since `takes`
   * was read ({@link #holdLate}).
   */
  async keep(
    instanceId: string,
    takes: Takes,
    {
      how,
      to,
      workspace,
    }: { how: WorkKept["how"]; to: string; workspace?: string }
  ): Promise<readonly Leaving[]> {
    await this.#read;
    // What went on without an earlier process of it goes with it.
    if (to !== instanceId) {
      for (const [procId, job] of this.#of(instanceId)) {
        await this.#write(procId, { ...job, session: to });
      }
      const former = [
        ...new Set([
          ...this.formerOf(to),
          ...this.formerOf(instanceId),
          instanceId,
        ]),
      ];
      await writeStateFile(formerFileOf(to), JSON.stringify(former));
      this.#former.set(to, former);
      await this.forgetFormer(instanceId);
    }
    const before = to === instanceId ? new Set(this.#jobs.keys()) : undefined;
    await this.#hold(takes, to);
    const late = await this.#holdLate(takes, to);
    const commands = await Promise.all(
      this.#of(to).flatMap(([procId, { pid, task }]) =>
        task && !before?.has(procId)
          ? [
              (async () => ({
                ...task,
                pid: (workspace && (await innerPidOf(workspace, pid))) || pid,
              }))(),
            ]
          : []
      )
    );
    if (commands.length > 0) {
      this.#say(to, {
        subtype: WORK_KEPT,
        uuid: `work-kept-${randomUUID()}`,
        kept: { commands, how },
      });
    }
    return [...takes.goesOn, ...late];
  }

  /**
   * What the commands of `takes` left behind between its reading and their
   * hold (a daemon one of them started, its launcher gone), held too. One
   * look finds it all where the keeper has cgroups: what they start from
   * their hold on is in their own. What can't be held ends with the process,
   * as it did, and is said.
   */
  async #holdLate(takes: Takes, to: string): Promise<readonly Leaving[]> {
    const { holder, shellMark } = takes;
    if (!holder || takes.goesOn.length === 0) {
      return [];
    }
    const held = new Set(
      takes.goesOn.map(({ pid, since }) => `${pid}@${since}`)
    );
    try {
      const goesOn = (await leftRoots(holder, shellMark))
        .filter(({ pid, since }) => !held.has(`${pid}@${since}`))
        .map(({ pid, since, started }) => ({ pid, since, started }));
      await this.#hold({ endsLeft: [], endsTasks: [], goesOn, holder }, to);
      return goesOn;
    } catch (error) {
      console.warn(
        `[agent] ${to}: what its commands left behind as they were held could not be held with them, and ends with its process: ${error instanceof Error ? error.message : String(error)}`
      );
      return [];
    }
  }

  /** What `takes` says can go on, written down and held by its keeper for `to`. */
  async #hold({ goesOn, holder }: Takes, to: string): Promise<void> {
    if (!holder || goesOn.length === 0) {
      return;
    }
    const jobs = goesOn.map((one) => ({
      procId: jobProcId(to, randomUUID()),
      job: {
        session: to,
        pid: one.pid,
        started: one.since,
        ...("taskId" in one
          ? {
              task: {
                ...(one.command === undefined ? {} : { command: one.command }),
                description: one.description,
                output: one.output,
                taskId: one.taskId,
              },
            }
          : {}),
      } satisfies Job,
    }));
    // Written first: an agent that ends in between finds each again.
    for (const { job, procId } of jobs) {
      await this.#write(procId, job);
    }
    try {
      await holder.client.keep(
        holder.procId,
        jobs.map(({ job, procId }) => ({
          pid: job.pid,
          procId,
          started: job.started,
        }))
      );
    } catch (error) {
      await Promise.all(jobs.map(({ procId }) => this.#forget(procId)));
      throw error;
    }
  }

  /**
   * Ends what of `session`'s went on without its process, for `only` its
   * background tasks (an interrupt, which leaves what a command left behind
   * as it always did) or all of it, and waits until it has. The session
   * hears nothing from here: the background tasks among them are answered,
   * each with the last of its output, for whoever ends them to tell.
   */
  async end(session: string, only?: "tasks"): Promise<EndedTask[]> {
    await this.#read;
    const ended = await Promise.all(
      this.#of(session)
        .filter(([, job]) => job.task || !only)
        .map(async ([procId, job]): Promise<EndedTask[]> => {
          await this.#endOne(procId, job);
          if (!job.task) {
            return [];
          }
          const { description, output, taskId } = job.task;
          const said = await tailOf(output);
          return [
            {
              description,
              taskId,
              type: "command",
              ...(said ? { output: said } : {}),
            },
          ];
        })
    );
    return ended.flat();
  }

  /**
   * What the sessions `ended` left running ends: each was stopped, and its
   * end confirmed, while no agent that knew of these ran here (a rollback to
   * a build from before them), so nothing had ended it. Answers those that
   * had any.
   */
  async endStopped(ended: readonly string[]): Promise<string[]> {
    await this.#read;
    const left = ended.filter((session) => this.#of(session).length > 0);
    await Promise.all(left.map((session) => this.end(session)));
    return left;
  }

  /** The sessions that went on as `session`: what they left running in its workspace is its own, under their names. */
  formerOf(session: string): readonly string[] {
    return this.#former.get(session) ?? [];
  }

  /** `session` ended, and what the sessions before it left with it. */
  async forgetFormer(session: string): Promise<void> {
    if (this.#former.delete(session)) {
      await rm(formerFileOf(session), { force: true });
    }
  }

  #of(session: string): [string, Job][] {
    return [...this.#jobs].filter(
      ([, job]) => job.session === session && !job.settled
    );
  }

  async #endOne(procId: string, job: Job): Promise<void> {
    // Settled first: its end is not told by a look that finds it gone.
    await this.#write(procId, { ...job, settled: true });
    const holder = await this.#keepers.holding(procId);
    if (!holder) {
      return;
    }
    await holder.client.signal(procId, "SIGTERM");
    const gone = await runPromise(
      lookUntil(
        {
          every: 100,
          deadlineMs: END_GRACE_MS,
          until: (running: boolean) => !running,
        },
        fromPromise(
          async () => (await this.#keepers.holding(procId)) !== undefined
        )
      )
    );
    if (gone.kind === "deadline") {
      await holder.client.signal(procId, "SIGKILL");
    }
    console.info(
      `[agent] ${workWords.workEnded(job.session, "asked to end what it left", [job.pid], [])}`
    );
  }

  /** Each kept command that ended told to its session, once; each nothing of which runs any more let go. */
  async #look(): Promise<void> {
    await this.#read;
    if (this.#jobs.size === 0) {
      return;
    }
    const running = new Map(
      (await processLineage()).map((row) => [row.pid, row.since])
    );
    const over: string[] = [];
    for (const [procId, job] of this.#jobs) {
      if (running.get(job.pid) === job.started) {
        continue;
      }
      over.push(procId);
      const said = job.task ? await tailOf(job.task.output) : "";
      // Read again: a stop may have asked its end meanwhile.
      if (this.#jobs.get(procId)?.settled) {
        continue;
      }
      if (job.task) {
        const { description, output, taskId } = job.task;
        this.#say(job.session, {
          subtype: WORK_ENDED,
          uuid: `work-ended-${procId}`,
          task_id: taskId,
          content: workWords.keptEnded(taskId, description, output, said),
        });
      }
      await this.#write(procId, { ...job, settled: true });
    }
    if (over.length === 0) {
      return;
    }
    // What such a command left behind is held on, under its id, until it
    // ends too; a keeper that could not be read says nothing of one.
    const held = new Map(
      (await this.#keepers.held()).map((proc) => [proc.procId, proc])
    );
    for (const procId of over) {
      const proc = held.get(procId);
      if (!proc?.alive) {
        proc?.client.release(procId, proc.pid);
        await this.#forget(procId);
      }
    }
  }

  async #write(procId: string, job: Job): Promise<void> {
    await writeStateFile(fileOf(procId), JSON.stringify(job));
    this.#jobs.set(procId, job);
  }

  async #forget(procId: string): Promise<void> {
    this.#jobs.delete(procId);
    await rm(fileOf(procId), { force: true });
  }

  async #readAll(): Promise<void> {
    const names = await readdir(sessionJobsDir()).catch((): string[] => []);
    for (const name of names) {
      try {
        if (name.startsWith(FORMER)) {
          this.#former.set(
            name.slice(FORMER.length),
            (await readRecord(join(sessionJobsDir(), name), FormerSchema)) ?? []
          );
        } else if (parseProcId(name).kind === "job") {
          const job = await readRecord(fileOf(name), JobSchema);
          if (job) {
            this.#jobs.set(name, job);
          }
        }
      } catch (error) {
        if (!isDamagedRecord(error)) {
          throw error;
        }
        await reportDamaged(error);
      }
    }
  }
}
