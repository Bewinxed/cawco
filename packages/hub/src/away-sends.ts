/**
 * WHAT THE PERSON SENT THAT WAITS FOR AN OFFLINE MACHINE, SAID WHERE THEY
 * WROTE IT. The hub keeps their words and acts for a session whose machine is
 * away, however long (sends.ts `deliverToSession`), one row each in
 * `sent_messages`. A message is drawn from that row in its conversation. A
 * comment on a page, a page's picks and a comment on a task are drawn on the
 * page and the task, which say what a send waits for by core held-sends.ts;
 * this reads the kept rows and says it there in those words, so every
 * surface that draws a held send draws this one.
 *
 * Nothing is kept here: a page's `meta.waits` is written from the rows as
 * they move ({@link AwaySends.moved}), and a task reads them as it is read
 * ({@link AwaySends.onTask}).
 */
import { byPerson } from "@cawco/core/harness";
import type { HeldSends } from "@cawco/core/held-sends";
import { type ArtifactNotice, parseArtifactNotice } from "@cawco/core/injected";
import { transcriptUserText } from "@cawco/core/transcript-rules";
import { awaySendWords } from "@cawco/core/words/held-sends";
import type { DbShape } from "./db";
import type { SentMessageRow } from "./db/sends";
import { soon } from "./soon";

/** A pin as a comments notice names it, one line of its section. */
const PIN_LINE = /^- Pin: (?<pin>\S+)$/gmu;

/** What of an artifact one notice carries: its comments, by pin, or its picks. */
export interface CarriedOf {
  picks: boolean;
  pins: string[];
}

/** An artifact's comments or picks as a kept send carries them; undefined for any other send. */
const noticeOf = (
  send: SentMessageRow
): { carried: CarriedOf; notice: ArtifactNotice } | undefined => {
  const text = transcriptUserText(send.body.message) ?? "";
  const notice = parseArtifactNotice(text);
  if (notice?.notice !== "comments" && notice?.notice !== "responses") {
    return;
  }
  return {
    notice,
    carried: {
      picks: notice.notice === "responses",
      pins: [...text.matchAll(PIN_LINE)].flatMap(
        ({ groups }) => groups?.pin ?? []
      ),
    },
  };
};

export interface AwaySendsDeps {
  /** What of artifact `id` waits for a machine, and why, moved (artifacts/service.ts `awaiting`). */
  readonly artifactWaits: (
    id: string,
    waits: HeldSends | null,
    of: CarriedOf & { by: string; ended: string | null; gone: boolean }
  ) => void;
  readonly db: Pick<DbShape, "getInstancesByIds" | "owedSends">;
  readonly machineName: (machineId: string) => string;
  /** Whether the machine's agent is connected. */
  readonly online: (machineId: string) => boolean;
  /** What waits of the person's comments on a task moved (tasks.ts `heldMoved`). */
  readonly taskMoved: (projectId: string, taskId: string) => void;
  /** Takes a send the hub keeps back; false when it keeps it no more (sends.ts `withdrawOwed`). */
  readonly withdraw: (send: SentMessageRow) => boolean;
}

/** The task `send` is the person's comments on, as `project/task`; undefined for any other. */
const taskOf = ({ body: { onTask } }: SentMessageRow): string | undefined =>
  onTask && `${onTask.projectId}/${onTask.taskId}`;

/** `send` kept in `onTasks` under its task while the hub holds it, and let go once it does not; its task, when it is words on one. */
const keepOnTask = (
  onTasks: Map<string, Map<string, SentMessageRow>>,
  send: SentMessageRow
): string | undefined => {
  const task = taskOf(send);
  if (!task) {
    return;
  }
  const kept = onTasks.get(task) ?? new Map<string, SentMessageRow>();
  if (send.state === "pending" && send.owedHeld) {
    onTasks.set(task, kept.set(send.uuid, send));
  } else {
    kept.delete(send.uuid);
  }
  return task;
};

export const createAwaySends = (deps: AwaySendsDeps) => {
  /** What `send` waits for, while the hub keeps it for a machine that is away; null otherwise. */
  const waitsOf = (send: SentMessageRow): HeldSends | null => {
    const [row] = deps.db.getInstancesByIds([send.instanceId]);
    return send.state === "pending" &&
      send.owedHeld &&
      row &&
      !deps.online(row.machineId)
      ? {
          at: send.acceptedAt.toISOString(),
          cause: "machine",
          why: awaySendWords.goesOnceBack(deps.machineName(row.machineId)),
        }
      : null;
  };

  /** The artifact send `moved` carries something of, said again from what is still kept for its session. */
  const sayOnArtifact = (
    moved: SentMessageRow,
    { carried, notice }: NonNullable<ReturnType<typeof noticeOf>>
  ): void => {
    const [oldest] = deps.db
      .owedSends({ instanceId: moved.instanceId })
      .filter((send) => noticeOf(send)?.notice.id === notice.id)
      .flatMap((send) => waitsOf(send) ?? []);
    deps.artifactWaits(notice.id, oldest ?? null, {
      ...carried,
      by: moved.instanceId,
      ended: moved.state === "failed" ? (moved.reason ?? "") : null,
      gone:
        moved.state === "read" ||
        (moved.state === "pending" && !moved.owedHeld),
    });
  };

  /**
   * The person's words on tasks the hub keeps, by task and uuid: read once
   * off the rows and kept as they move, as every task of a board is read
   * against it.
   */
  let onTasks: Map<string, Map<string, SentMessageRow>> | undefined;
  const tasksKept = () => {
    if (!onTasks) {
      onTasks = new Map();
      for (const send of deps.db.owedSends("every")) {
        keepOnTask(onTasks, send);
      }
    }
    return onTasks;
  };

  return {
    /** Whether the hub keeps `send` for a machine that is away. */
    waits: (send: SentMessageRow): boolean => waitsOf(send) !== null,

    /**
     * One of the person's sends moved: kept, handed over, read, taken back or
     * ended. Said once the step that moved it is over, as one step can take a
     * waiting notice back and keep the one that stands in its place.
     */
    moved(send: SentMessageRow): void {
      const told =
        send.body.origin?.kind === "system" ? noticeOf(send) : undefined;
      if (told) {
        soon(() => sayOnArtifact(send, told));
        return;
      }
      const task = keepOnTask(tasksKept(), send);
      if (task) {
        const [project = "", id = ""] = task.split("/");
        soon(() => deps.taskMoved(project, id));
      }
    },

    /**
     * The person deleted a comment on artifact `id` while it waited for
     * `instanceId`'s machine: each waiting notice that carries a comment not
     * in `standing` is taken back whole. Answers the comments that stand of
     * those it carried, which are owed again.
     */
    deleted(
      instanceId: string,
      id: string,
      standing: ReadonlySet<string>
    ): string[] {
      return deps.db.owedSends({ instanceId }).flatMap((send) => {
        const told = noticeOf(send);
        const pins = told?.notice.id === id ? told.carried.pins : [];
        return pins.some((pin) => !standing.has(pin)) &&
          waitsOf(send) &&
          deps.withdraw(send)
          ? pins.filter((pin) => standing.has(pin))
          : [];
      });
    },

    /** How many of the person's own words and acts the hub keeps for the sessions of `of`: what a deletion of them takes with it. */
    kept: (
      of: { instanceId: string } | { machineId: string } | { projectId: string }
    ): number => {
      const sends = deps.db.owedSends("projectId" in of ? "every" : of);
      const projectOf = (id: string) =>
        deps.db.getInstancesByIds([id])[0]?.projectId;
      return sends.filter(
        ({ body: { origin }, instanceId }) =>
          !!origin &&
          byPerson(origin) &&
          (!("projectId" in of) || projectOf(instanceId) === of.projectId)
      ).length;
    },

    /** The person's comments on task `taskId` that wait for a machine, each by when it was written, ms, with what it waits for. */
    onTask(projectId: string, taskId: string): ReadonlyMap<number, HeldSends> {
      const kept = tasksKept().get(`${projectId}/${taskId}`)?.values() ?? [];
      return new Map(
        [...kept].flatMap((send) => {
          const waits = waitsOf(send);
          return waits
            ? (send.body.onTask?.comments ?? []).map(
                (at): [number, HeldSends] => [at, waits]
              )
            : [];
        })
      );
    },
  };
};

export type AwaySends = ReturnType<typeof createAwaySends>;
