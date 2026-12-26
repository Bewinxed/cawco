/**
 * A BROKEN LAW BECOMES A DEFECT TASK (core invariant.ts, laws.ts). A law is
 * a programmer's error in CawCo's own code, so its first break files one
 * task for agents in the project whose repository is CawCo's, labelled and
 * triaged as the project's other defects are, for dispatch to take. A later
 * break of the same law, while that task is open, is a comment on it; once
 * it is done or dropped, the next break files a new one. The person sees
 * the task on the board as he sees any defect, never the law on his screen.
 *
 * The project is the one with a checkout of CawCo's repository among its
 * places: a place whose root commit (`project_places.root`, read where the
 * checkout is, machine-commands.ts `learnCheckout`) is CawCo's
 * (`CAWCO_ROOT_COMMIT`), the checkout its delegates are cut from. The hub's
 * own bare repositories are not it: a project's main one there is its
 * folder's, and a repository its delegates work in is held there only once
 * one is cut from it (build-box's "cockpit" project, 2026-11-19, holds none of
 * CawCo's). A fleet that does not develop CawCo has none, and files nothing:
 * the `[law]` log line says so, and the next break looks again.
 *
 * More than one project may hold it. The law's open task is looked for in
 * each, the oldest project first, and the break goes on the first one found;
 * with none open, a new one is filed in the oldest project. So a break is
 * always on one task, and a project made later moves nothing.
 *
 * A break that could not be written is kept and tried again each
 * {@link LAW_NOTE_GAP_MS} until it is: the note that goes through says since
 * when and why the ones before it did not, and the person is told once, as
 * the first one fails ({@link LawTasksDeps.unwritten}).
 *
 * A law broken on every board publish breaks many times a second, and each
 * comment is a commit in the project's folder: the breaks after the first
 * are gathered into one comment per law at most every
 * {@link LAW_NOTE_GAP_MS}, which counts them and carries the newest.
 */
import {
  CAWCO_ROOT_COMMIT,
  developsCawco,
} from "@cawco/core/binary-distribution";
import { detach, failureOf } from "@cawco/core/detach";
import {
  type InvariantBroken,
  LAWS,
  type Law,
  type LawAbout,
} from "@cawco/core/invariant";
import { shortSha } from "@cawco/core/short-id";
import { type AnyProblem, isProblem } from "./refusal";
import { hubActor, type Tasks } from "./tasks";

/** The least time between two writes on one law's task, a failed one's next try among them: 10 min. */
const LAW_NOTE_GAP_MS = 600_000;

/** Each law's task title: the law in plain words, as a defect is named. */
const LAW_TITLES: Record<Law, string> = {
  "running-session-machine-connected":
    "Stop serving a session as running on a machine the hub has no socket for",
  "register-spawned-nothing":
    "Send an agent's first register before any harness probe starts",
  "live-workspace-judge-answers":
    "Keep a judge answering in every workspace a session runs in",
  "owed-send-machine-has-deadline":
    "Stop keeping a send its sender can make again for a machine that reads offline",
  "artifact-notice-drawn":
    "Draw every artifact message as an artifact notice, never as the person's words",
  "control-reads-keyed":
    "Read the hub's large tables by key on its control connection, never whole",
};

/** The task's own field naming its law: how a later break finds it open. */
const LAW_FIELD = "law";

/** What the project's other defects carry, which dispatch reads as a defect ready for an agent. */
const DEFECT = {
  labels: ["defect"],
  fields: { triage: "ready-for-agent" },
};

/** One break, as its task tells it. */
interface Occurrence {
  about: LawAbout;
  at: Date;
  message: string;
  /** Where it was raised: the function and file the stack names first outside the law's own code. */
  place: string;
}

/** Breaks of one law not yet on its task: how many, and the newest. */
interface Owed {
  count: number;
  /** Set once a write of them failed: since when nothing reached the task, and why the last try did not. */
  missed?: { since: Date; why: string };
  newest: Occurrence;
}

/** A break that is on no task: where it was to go, and why it is not there. */
export interface Unwritten {
  law: Law;
  projectId: string;
  /** The law's open task; null when it was to be a new one, or none could be read. */
  taskId: string | null;
  why: string;
}

/** The frames of the law's own code, which never name where it was raised. */
const LAW_FRAMES = /\/(?:core\/src\/invariant|hub\/src\/laws)\.ts:/u;
/** A stack frame: `at fn (file:line:col)` or `at file:line:col`. */
const FRAME = /^\s*at (?:(.+?) \((.+)\)|(.+))$/u;
/** A path from the repository's packages on, wherever it was built. */
const PACKAGES = /^.*?\/(packages\/)/u;

/** Where `error` was raised: `fn in packages/…/file.ts:line:col`, else what the stack lacks. */
const placeOf = (error: InvariantBroken): string => {
  for (const line of (error.stack ?? "").split("\n").slice(1)) {
    const frame = FRAME.exec(line);
    const file = frame?.[2] ?? frame?.[3];
    if (!file || LAW_FRAMES.test(file)) {
      continue;
    }
    const path = file.replace(PACKAGES, "$1");
    return frame?.[1] ? `${frame[1]} in ${path}` : path;
  }
  return "not in its stack";
};

/** The ids a break names, one line each, or that it named none. */
const aboutLines = (about: LawAbout): string[] => {
  const lines = [
    ...(about.session ? [`- Session: ${about.session}`] : []),
    ...(about.send ? [`- Send: ${about.send}`] : []),
    ...(about.machine ? [`- Machine: ${about.machine}`] : []),
  ];
  return lines.length > 0 ? lines : ["- It names no session, send or machine."];
};

/** One break, as lines of markdown. */
const occurrenceLines = (one: Occurrence): string[] => [
  `- When: ${one.at.toISOString()}`,
  `- Raised at: \`${one.place}\``,
  ...aboutLines(one.about),
  "",
  "```",
  one.message,
  "```",
];

/** That earlier writes failed, so silence before this one is not read as the law holding. */
const missedLines = ({ missed }: Owed): string[] =>
  missed
    ? [
        "",
        `Nothing could be written here from ${missed.since.toISOString()} until now: ${missed.why}`,
      ]
    : [];

/** A new law task's description: the law, the break, and what to do. */
const filedWords = (law: Law, owed: Owed, version: string): string =>
  [
    `The hub caught the system law \`${law}\` broken (core \`packages/core/src/invariant.ts\`, \`LAWS\`): “${LAWS[law]}”`,
    "",
    `The frame or request it was found in failed. The hub logged it as a \`[law]\` line on hub ${version}.${owed.count > 1 ? ` It broke ${owed.count} times before this task was filed; the newest:` : ""}`,
    "",
    ...occurrenceLines(owed.newest),
    ...missedLines(owed),
    "",
    "Find the code that let the law break, from the facts above and the law's own comment in `LAWS`, and fix the rule that produced it. A later break of this law while this task is open is a comment here.",
  ].join("\n");

/** A later break's comment on the open task. */
const noteWords = (owed: Owed): string =>
  [
    owed.count > 1
      ? `Broken again, ${owed.count} times since the last note; the newest:`
      : "Broken again:",
    "",
    ...occurrenceLines(owed.newest),
    ...missedLines(owed),
  ].join("\n");

export interface LawTasksDeps {
  /** A timer the hub's lifetime ends (lifetime.ts `after`). */
  after: (name: string, ms: number, run: () => void) => unknown;
  /** Every project the hub has, when it was made, and the root commit of each of its places (null: not a checkout, or not read yet). */
  projects: () => readonly {
    createdAt: Date;
    id: string;
    places: readonly { root: string | null }[];
  }[];
  tasks: Pick<Tasks, "comment" | "create" | "list">;
  /** Tells the person a break is on no task: once, until one of that law's is written again. */
  unwritten: (unwritten: Unwritten) => void;
  /** The hub's version, as the description names it. */
  version: string;
}

/** Why a call to the tasks did not go through: its refusal, or what it threw. */
type Failed = AnyProblem | Error;

const failed = (answer: unknown): answer is Failed =>
  answer instanceof Error || isProblem(answer);

const whyOf = (answer: Failed): string =>
  answer instanceof Error ? failureOf(answer) : answer.response.detail;

/** What a call to the tasks threw, as an answer: one project's fault never keeps the next from being read. */
const thrown = (error: unknown): Error =>
  error instanceof Error ? error : new Error(failureOf(error));

export const createLawTasks = (deps: LawTasksDeps) => {
  const actor = hubActor("a system law broke");
  /** Breaks not yet on their task, by law. */
  const owed = new Map<Law, Owed>();
  /** Laws whose task is being written or whose gap is running: a break meanwhile waits in {@link owed}. */
  const writing = new Set<Law>();

  /**
   * Puts `due` on the law's open task, else on a new one; answers why it is
   * on neither. In a fleet that does not develop CawCo there is no task to
   * write, which is no failure.
   */
  const write = async (law: Law, due: Owed): Promise<Unwritten | undefined> => {
    const holders = deps
      .projects()
      .filter((project) => developsCawco(project.places))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const [oldest] = holders;
    if (!oldest) {
      console.error(
        `[law] ${law}: no task filed: no project on this hub has a checkout of CawCo's repository (root commit ${shortSha(CAWCO_ROOT_COMMIT)}) among its places.`
      );
      return;
    }
    /** The oldest project whose tasks read, where a new task goes. */
    let home: string | undefined;
    let unread = "";
    for (const { id: projectId } of holders) {
      const listed = await deps.tasks
        .list(projectId, { fields: { [LAW_FIELD]: law } })
        .catch(thrown);
      if (failed(listed)) {
        unread ||= whyOf(listed);
        console.error(
          `[law] ${law}: project ${projectId}'s tasks were not read: ${whyOf(listed)}`
        );
        continue;
      }
      const open = listed.tasks.find(
        (task) => task.kind !== "done" && task.kind !== "dropped"
      );
      if (open) {
        const noted = await deps.tasks
          .comment(projectId, open.id, noteWords(due), actor)
          .catch(thrown);
        if (failed(noted)) {
          return { law, projectId, taskId: open.id, why: whyOf(noted) };
        }
        console.info(
          `[law] ${law}: noted on ${open.id} in project ${projectId}`
        );
        return;
      }
      home ??= projectId;
    }
    if (!home) {
      return { law, projectId: oldest.id, taskId: null, why: unread };
    }
    const filed = await deps.tasks
      .create(
        home,
        {
          title: LAW_TITLES[law],
          description: filedWords(law, due, deps.version),
          labels: DEFECT.labels,
          fields: { ...DEFECT.fields, [LAW_FIELD]: law },
        },
        actor
      )
      .catch(thrown);
    if (failed(filed)) {
      return { law, projectId: home, taskId: null, why: whyOf(filed) };
    }
    console.info(`[law] ${law}: filed as ${filed.id} in project ${home}`);
  };

  /** Keeps `due`, which did not reach its task, under the breaks since. */
  const keep = (law: Law, due: Owed, why: string): void => {
    const since = owed.get(law);
    owed.set(law, {
      count: due.count + (since?.count ?? 0),
      newest: since?.newest ?? due.newest,
      missed: { since: due.missed?.since ?? due.newest.at, why },
    });
  };

  /** Writes what is owed on `law`, then waits out its gap, until nothing is owed. */
  const drain = async (law: Law): Promise<void> => {
    for (;;) {
      const due = owed.get(law);
      if (!due) {
        writing.delete(law);
        return;
      }
      owed.delete(law);
      try {
        const unwritten = await write(law, due);
        if (unwritten) {
          const { projectId, why } = unwritten;
          console.error(
            `[law] ${law}: its task in project ${projectId} was not written: ${why}`
          );
          if (!due.missed) {
            deps.unwritten(unwritten);
          }
          keep(law, due, why);
        }
      } catch (error) {
        console.error(
          `[law] ${law}: its task was not written: ${failureOf(error)}`
        );
        keep(law, due, failureOf(error));
      }
      await new Promise<void>((resolve) => {
        deps.after("law note gap", LAW_NOTE_GAP_MS, resolve);
      });
    }
  };

  return {
    /** Takes one break (laws.ts `fileWith`): on its law's task now, or in the next note. */
    broke: (error: InvariantBroken): void => {
      const one: Occurrence = {
        about: error.about,
        at: new Date(),
        message: error.message,
        place: placeOf(error),
      };
      const due = owed.get(error.law);
      owed.set(error.law, { count: (due?.count ?? 0) + 1, newest: one });
      if (writing.has(error.law)) {
        return;
      }
      writing.add(error.law);
      detach(drain(error.law), `law ${error.law}'s task`);
    },
  };
};
