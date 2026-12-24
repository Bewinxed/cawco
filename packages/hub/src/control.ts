/**
 * TAKING CHARGE OF SESSIONS: every session has at most one controller (core
 * controller.ts `controllerOf`), and this is the one place it changes hands
 * while the session lives. A handover takes a list and is all or nothing:
 * each session is checked before any moves, and they move in one transaction
 * with what waits on their controller (db/control.ts). It changes who
 * directs a session and who hears it, and nothing else about it: a turn or
 * a landing under way goes on, and reports to whoever directs it by then.
 *
 * - **orchestrate**, a session's tool: it takes charge of sessions nobody
 *   directs; hands those it directs to another; lets them go. Sessions
 *   another directs are the person's to move: one approval naming every one
 *   of them (asks.ts), approved at once in Full Send. Its answer is the
 *   briefing: a row for each (delegation-tree.ts `table`), read off the
 *   hub's records and the machines, waking none.
 * - **the person's own**, from a session's menu: at once ({@link Control.move}).
 *
 * A session that ends directs nothing: its row's end frees what it directed
 * (db/control.ts `freeControlled`); one a continuation goes on in directs it
 * all (continuations.ts `carryWork`).
 */

import { controllerOf } from "@cawco/core/controller";
import type { InstanceRow } from "@cawco/core/protocol";
import {
  ControlAskSchema,
  type ControlTaken,
  ORCHESTRATE,
} from "@cawco/core/session-control";
import { isHubParent } from "@cawco/core/triggers";
import { controlWords } from "@cawco/core/words/control";
import { ElysiaStatus, problem } from "elysia";
import { z } from "zod";
import type { DbShape } from "./db";
import type { HandedOver, MovedAsk } from "./db/control";
import type { SessionTable } from "./delegation-tree";
import { byHandle, type Handled, handleId, isHandle } from "./handles";
import { CONTROL_ORIGIN } from "./hub-words";
import { boardTitle, sessionLabel } from "./labels";
import { defineTool } from "./mcp-tool";
import { controlTableWords } from "./presenters/sessions";

export interface ControlDeps {
  /** An ask that came with a session, to the session that answers it now (ask-routing.ts `askAgain`). */
  readonly askAgain: (controller: InstanceRow, asked: MovedAsk) => void;
  /** Records the call as the person's ask (asks.ts), in the words it answers; undefined in Full Send, when it runs now. */
  readonly askPerson: (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>
  ) => Promise<string | undefined>;
  /** The asks these sessions had routed to whoever directed them are the person's (ask-routing.ts `asksReturn`). */
  readonly asksReturn: (sessions: readonly string[]) => void;
  readonly db: Pick<
    DbShape,
    "control" | "getInstancesByIds" | "instanceIdOf" | "listInstances"
  >;
  /** The sessions whose id begins with `prefix`, on the board or off it. */
  readonly instancesByPrefix: (prefix: string) => InstanceRow[];
  /** Whether nothing reaches the session ever again (server.ts `overForGood`). */
  readonly overForGood: (row: InstanceRow) => boolean;
  /** Each delegate's item to its new parent's tray (work-items.ts `handedOver`). */
  readonly publishItems: (delegates: readonly string[]) => void;
  /** Sessions as rows (delegation-tree.ts `table`). */
  readonly table: (ids: readonly string[]) => Promise<SessionTable>;
  /** The hub's quiet note to a session (server.ts `tellSession`). */
  readonly tell: (
    instanceId: string,
    text: string,
    note: { line: string; name: string; quiet: true }
  ) => void;
}

/** What `orchestrate` answers: what it did, and the sessions it directs now, when it took any. */
export interface Orchestrated extends SessionTable {
  did: string;
}

const KEYS: Handled<InstanceRow> = {
  id: (row) => row.id,
  names: (row) => [boardTitle(row)],
  said: (row) => `${boardTitle(row)} (${sessionLabel(row).tag})`,
};

const namedOf = (row: InstanceRow): { id: string; title: string } => ({
  id: row.id,
  title: boardTitle(row),
});

/** The statuses of a session that runs nothing until someone starts it again: it can take charge of none. */
const ENDED: ReadonlySet<string> = new Set(["stopping", "stopped"]);

export const createControl = (deps: ControlDeps) => {
  const { db } = deps;
  const rowOf = (id: string | null): InstanceRow | undefined =>
    id ? db.getInstancesByIds([id])[0] : undefined;

  /** The session `asked` names, by any handle a tool takes or its title; the refusal of one that names none. */
  const sessionNamed = (asked: string) => {
    const listed = db.listInstances();
    const known = new Set(listed.map((row) => row.id));
    // A former id is its session's now; one off the board is still a session.
    const now = rowOf(db.instanceIdOf(handleId(asked)));
    const beyond = [
      ...(now ? [now] : []),
      ...(isHandle(asked) ? deps.instancesByPrefix(handleId(asked)) : []),
    ].filter((row) => !known.has(row.id));
    try {
      return (
        now ??
        byHandle(
          asked,
          [...listed, ...new Map(beyond.map((row) => [row.id, row])).values()],
          KEYS,
          "session"
        )
      );
    } catch (error) {
      return problem(404, {
        code: "control-session-unnamed",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const refused = <Code extends string>(code: Code, detail: string) =>
    problem(409, { code, detail });

  /** The sessions above `to`: those that direct it, and those it nests under, which a stop and an account's move walk. */
  const aboveOf = (
    to: InstanceRow
  ): { controllers: Set<string>; parents: Set<string> } => {
    const up = (next: (row: InstanceRow) => string | null | undefined) => {
      const above = new Set<string>();
      for (
        let at = rowOf(next(to) ?? null);
        at && !above.has(at.id);
        at = rowOf(next(at) ?? null)
      ) {
        above.add(at.id);
      }
      return above;
    };
    return {
      controllers: up(controllerOf),
      parents: up((row) => row.parentInstanceId),
    };
  };

  /** Why `to` can't direct `rows`, each that would move; undefined when it can. */
  const intoRefusal = (rows: readonly InstanceRow[], to: InstanceRow) => {
    if (rows.some((row) => row.id === to.id)) {
      return refused("control-self", controlWords.refusedInto(namedOf(to)));
    }
    if (deps.overForGood(to) || to.continuedInto) {
      return refused(
        "control-into-gone",
        controlWords.refusedGone(namedOf(to))
      );
    }
    if (ENDED.has(to.status)) {
      return refused(
        "control-into-stopped",
        controlWords.refusedStopped(namedOf(to))
      );
    }
    if (to.workItemId && rows.some((row) => !row.workItemId)) {
      return refused(
        "control-into-item",
        controlWords.refusedItem(namedOf(to))
      );
    }
    const above = aboveOf(to);
    // A delegate is walked under who directs it; any other session keeps its parent, whatever the rails draw.
    const loop = rows.find(
      (row) =>
        above.controllers.has(row.id) ||
        (row.workItemId && above.parents.has(row.id))
    );
    return loop
      ? refused(
          "control-loop",
          controlWords.refusedLoop(namedOf(loop), namedOf(to))
        )
      : undefined;
  };

  /** Why `rows` can't go to `to` (the person, for null), the first that stops it; undefined when they all can. */
  const refusalOf = (rows: readonly InstanceRow[], to: InstanceRow | null) => {
    for (const row of rows) {
      const named = namedOf(row);
      if (deps.overForGood(row) || row.continuedInto) {
        return refused("control-gone", controlWords.refusedGone(named));
      }
      if (row.workItemId && isHubParent(row.parentInstanceId)) {
        return refused("control-hubs", controlWords.refusedHubs(named));
      }
      if (row.workItemId && !to) {
        return refused("control-delegate", controlWords.refusedRelease(named));
      }
    }
    return to ? intoRefusal([...rows, ...alongWith(rows)], to) : undefined;
  };

  /** The delegates a group not yet reported brings along with `rows` (db/control.ts `handOver`). */
  const alongWith = (rows: readonly InstanceRow[]): InstanceRow[] =>
    db.getInstancesByIds(db.control.alongWith(rows.map((row) => row.id)));

  /** Each session that directed some of `rows` till now, but `to` and `by`, told they answer to `to`. */
  const tellFormer = (
    before: ReadonlyMap<string | null, InstanceRow[]>,
    to: InstanceRow | null,
    by: string | null
  ): void => {
    for (const [from, theirs] of before) {
      if (from && from !== to?.id && from !== by) {
        deps.tell(
          from,
          controlWords.taken(theirs.map(namedOf), to && namedOf(to)),
          {
            name: CONTROL_ORIGIN,
            line: controlWords.takenLine(
              theirs.length,
              to ? boardTitle(to) : null
            ),
            quiet: true,
          }
        );
      }
    }
  };

  /** `to` told what it was handed, by the table `orchestrate` answers, when it did not take them itself. */
  const brief = async (
    to: InstanceRow,
    by: InstanceRow | null,
    ids: readonly string[]
  ): Promise<void> => {
    const table = await deps.table(ids);
    deps.tell(
      to.id,
      `${controlWords.handed(by && namedOf(by), ids.length)}\n\n${controlTableWords(table)}`,
      {
        name: CONTROL_ORIGIN,
        line: controlWords.handedLine(ids.length),
        quiet: true,
      }
    );
  };

  /**
   * `rows` directed by `to` (the person, for null) from here, all of them or
   * none: moved, and everyone it changes told, but `by`, the session that
   * asked, whose own answer says it. Answers every session that moved, those
   * a group brought along included.
   */
  const apply = (
    rows: readonly InstanceRow[],
    to: InstanceRow | null,
    by: InstanceRow | null
  ) => {
    const refusal = refusalOf(rows, to);
    if (refusal) {
      return refusal;
    }
    const moving = rows.filter((row) => controllerOf(row) !== (to?.id ?? null));
    const along = alongWith(moving);
    const moved: HandedOver = db.control.handOver(
      moving.map((row) => row.id),
      to?.id ?? null
    );
    tellFormer(
      Map.groupBy([...moving, ...along], controllerOf),
      to,
      by?.id ?? null
    );
    deps.publishItems(moved.delegates);
    if (to) {
      for (const one of moved.asks) {
        deps.askAgain(to, one);
      }
    } else {
      deps.asksReturn(moved.standalone);
    }
    console.log(
      `[control] ${by ? by.id : "the person"} hands ${[...moved.standalone, ...moved.delegates].join(", ") || "nothing"} to ${to?.id ?? "the person"}: ${moved.items} work item(s), ${moved.queuedItems} queued delegate(s), ${moved.queuedStarts} queued start(s), ${moved.asks.length} open ask(s)`
    );
    return { along, ids: [...rows, ...along].map((row) => row.id) };
  };

  /** `rows` directed by `actor` from here, and the table of them. */
  const take = async (actor: InstanceRow, rows: readonly InstanceRow[]) => {
    const done = apply(rows, actor, actor);
    if (done instanceof ElysiaStatus) {
      return done;
    }
    const table = await deps.table(done.ids);
    return {
      ...table,
      did: [
        controlWords.took(done.ids.length),
        ...(done.along.length > 0
          ? [controlWords.along(done.along.map(namedOf))]
          : []),
      ].join(" "),
    } satisfies Orchestrated;
  };

  const did = (words: string): Orchestrated => ({
    did: words,
    rows: [],
    shared: { files: [], folders: [] },
  });

  /** `rows`, every one `actor`'s, handed to the session `asked` names, or let go. */
  const handOn = (
    actor: InstanceRow,
    rows: readonly InstanceRow[],
    asked: string | null
  ) => {
    const other = rows.find((row) => controllerOf(row) !== actor.id);
    if (other) {
      return problem(403, {
        code: "control-not-yours",
        detail: controlWords.refusedNotYours(namedOf(other)),
      });
    }
    const to = asked === null ? null : sessionNamed(asked);
    if (to instanceof ElysiaStatus) {
      return to;
    }
    const done = apply(rows, to, actor);
    if (done instanceof ElysiaStatus) {
      return done;
    }
    const names = db.getInstancesByIds(done.ids).map(namedOf);
    if (!to) {
      return did(controlWords.released(names));
    }
    briefLater(to, actor, done.ids);
    return did(controlWords.gave(names, namedOf(to)));
  };

  /** {@link brief}, told once its rows are read; a read that throws is the log's. */
  const briefLater = (
    to: InstanceRow,
    by: InstanceRow | null,
    ids: readonly string[]
  ): void => {
    brief(to, by, ids).catch((error: unknown) => {
      console.warn(
        `[control] ${to.id} was not briefed on ${ids.join(", ")}: ${error instanceof Error ? error.message : String(error)}`
      );
    });
  };

  /** The sessions `asked` names, each once; the refusal of the first that names none. */
  const sessionsNamed = (asked: readonly string[]) => {
    const rows = new Map<string, InstanceRow>();
    for (const one of asked) {
      const row = sessionNamed(one);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      rows.set(row.id, row);
    }
    return [...rows.values()];
  };

  return {
    /**
     * `orchestrate` from `actor`: it directs `sessions` from here, hands
     * those it directs to `to`, or lets them go (`release`). Taking one
     * another session directs is the person's to approve: then its answer is
     * their ask's words, and nothing moved.
     */
    orchestrate: async (
      actor: InstanceRow,
      asked: { release?: boolean; sessions: string[]; to?: string }
    ) => {
      if (asked.release && asked.to) {
        return problem(400, {
          code: "control-both",
          detail: controlWords.refusedBoth,
        });
      }
      const rows = sessionsNamed(asked.sessions);
      if (rows instanceof ElysiaStatus) {
        return rows;
      }
      if (asked.release || asked.to) {
        return handOn(actor, rows, asked.to ?? null);
      }
      if (rows.some((row) => row.id === actor.id)) {
        return refused("control-self", controlWords.refusedSelf);
      }
      // Refused before the person is asked what could not be done.
      const refusal = refusalOf(rows, actor);
      if (refusal) {
        return refusal;
      }
      // Every session that would move, those a group brings along included.
      const taken = [...rows, ...alongWith(rows)].map((row): ControlTaken => {
        const from = rowOf(controllerOf(row));
        return {
          ...namedOf(row),
          from: from && from.id !== actor.id ? namedOf(from) : null,
        };
      });
      const recorded = taken.some((one) => one.from)
        ? await deps.askPerson(actor, ORCHESTRATE, { sessions: taken })
        : undefined;
      return recorded ?? (await take(actor, rows));
    },

    /** An approved `orchestrate`, run for `asker`: every session as the approval named it, or none. */
    runApproved: async (input: Record<string, unknown>, asker: InstanceRow) => {
      const asked = ControlAskSchema.safeParse(input);
      if (!asked.success) {
        return problem(400, {
          code: "control-approval-unread",
          detail: controlWords.unreadApproval,
        });
      }
      const rows: InstanceRow[] = [];
      for (const { from, id, title } of asked.data.sessions) {
        const row = rowOf(db.instanceIdOf(id));
        if (!row) {
          return refused(
            "control-gone",
            controlWords.refusedGone({ id, title })
          );
        }
        const now = controllerOf(row);
        if (now && now !== asker.id && now !== from?.id) {
          return refused(
            "control-moved",
            controlWords.refusedMoved({ id, title })
          );
        }
        rows.push(row);
      }
      const done = await take(asker, rows);
      return done instanceof ElysiaStatus ? done : orchestratedWords(done);
    },

    /** The person hands `sessions` to `to`, or takes them back (null): at once. */
    move: (sessions: readonly string[], to: string | null) => {
      const rows = sessionsNamed(sessions);
      if (rows instanceof ElysiaStatus) {
        return rows;
      }
      const target = to === null ? null : sessionNamed(to);
      if (target instanceof ElysiaStatus) {
        return target;
      }
      const done = apply(rows, target, null);
      if (done instanceof ElysiaStatus) {
        return done;
      }
      if (target) {
        briefLater(target, null, done.ids);
      }
      return { moved: done.ids };
    },
  };
};

export type Control = ReturnType<typeof createControl>;

/** `orchestrate`'s answer in words: what it did, then the table. */
const orchestratedWords = (answer: Orchestrated): string =>
  answer.rows.length === 0
    ? answer.did
    : `${answer.did}\n\n${controlTableWords(answer)}`;

export const ORCHESTRATE_DEFINITION = defineTool(
  ORCHESTRATE,
  "Takes charge of sessions that already run, so their results and questions come to you, and answers with where each one stands. Use it when the person asks you to orchestrate, coordinate or look after existing sessions, and with `to` or `release` when they are to answer to another session or to the person again.",
  {
    sessions: z
      .array(z.string().trim().min(1))
      .min(1)
      .describe(
        "Each session by its handle, id or cawco: link (cockpit#5a167bde), or its title; list_sessions finds them. All of them move, or none."
      ),
    to: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe("Hands sessions you direct to this session instead."),
    release: z
      .boolean()
      .optional()
      .describe("true lets sessions you direct answer to the person again."),
  },
  (answer: Orchestrated | string) =>
    typeof answer === "string" ? answer : orchestratedWords(answer)
);
