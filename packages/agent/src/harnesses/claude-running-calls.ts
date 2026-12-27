/**
 * The calls a Claude Code process runs, read off the lines it writes: as each
 * comes, and out of its keeper's ring as an agent takes the process back
 * (claude.ts `adopt`). One reader for both, so a call begun before an agent's
 * restart is the same call after it: it moves aside for a message, a refusal
 * names it, and a command cut with its process is told. A call a hook changed
 * is the call as changed (claude-changed-calls.ts).
 */
import { CLAUDE } from "@cawco/core/harness/claude";
import { isRecord } from "@cawco/core/is-record";
import type { CallChange, NeutralToolUse } from "@cawco/core/session-messages";
import { fieldOf } from "../json-field";
import {
  callAs,
  changeIn,
  type HookChange,
  ranAs,
} from "./claude-changed-calls";

/** The CLI's shell tools: a command one runs is cut with its process. */
const SHELL_TOOLS: ReadonlySet<string> = new Set([
  ...CLAUDE.tools.shell,
  ...CLAUDE.tools.powershell,
]);

/** The tools whose call the CLI runs as a task of its own, and says so as the call's work begins (`task_started`). */
const RUN_AS_TASKS: ReadonlySet<string> = new Set([
  ...SHELL_TOOLS,
  "Agent",
  "Task",
]);

/** One call, from its `tool_use` until its `tool_result` (its own, or the one a call moved aside answers with) or its turn's end. */
export interface RunningCall {
  /** Its work began: false while a hook, a rule or an ask may still stop it. */
  readonly began: boolean;
  /** What a hook changed of it: `input` is then what it runs with. */
  readonly changed?: CallChange;
  readonly input: unknown;
  /** The main thread's own, never a subagent's. */
  readonly main: boolean;
  readonly name: string;
  /** The call that started the subagent whose call it is. */
  readonly parent?: string;
  /**
   * The task the CLI runs a shell command as (its `task_started`), whose
   * output it spools to `<temp root>/claude-<uid>/<project>/<session
   * id>/tasks/<task id>.output` as it comes and deletes once the command ends
   * (Claude Code 2.1.309, read on 2026-10-24). A process killed mid-command
   * leaves it.
   */
  readonly taskId?: string;
}

/** The calls a line ended ({@link RunningCalls.read}). */
export type EndedCalls = ReadonlyMap<string, RunningCall | undefined>;

/** A shell command, and the task it runs as ({@link RunningCall.taskId}). */
export interface RunningShell {
  readonly command: string;
  readonly taskId?: string;
}

/** The command a shell tool's call runs, as its input names it; none for any other call. */
const commandOf = ({ input, name }: RunningCall): string | undefined => {
  const command = SHELL_TOOLS.has(name) ? fieldOf(input, "command") : undefined;
  return typeof command === "string" ? command : undefined;
};

/** The blocks of one type a line's or a stored record's message holds; none for one that is words alone. */
export const blocksOf = (
  message: unknown,
  type: string
): Record<string, unknown>[] => {
  const content = fieldOf(message, "content");
  return Array.isArray(content)
    ? content.filter(
        (block): block is Record<string, unknown> =>
          isRecord(block) && block.type === type
      )
    : [];
};

export class RunningCalls {
  /** By `tool_use` id, oldest first. */
  readonly #calls = new Map<string, RunningCall>();
  /** The command of each shell task seen to start, by task id, while it runs. */
  readonly #tasks = new Map<string, string>();
  /** The changes the turn's hooks have made so far, as each ended. */
  #changes: HookChange[] = [];
  /** The calls that ran with an input neither the model wrote nor a hook was seen to make, as they ran, until their results. */
  readonly #unsaid = new Map<string, NeutralToolUse>();

  /** Reads `line`, the next one the process wrote; answers the calls it ended, by `tool_use` id: undefined for one never seen to begin. */
  read(line: unknown): EndedCalls {
    const ended = new Map<string, RunningCall | undefined>();
    switch (fieldOf(line, "type")) {
      case "result":
        this.#calls.clear();
        this.#changes = [];
        this.#unsaid.clear();
        break;
      case "system":
        this.#readTask(line);
        this.readHook(line);
        break;
      case "assistant":
        this.#begin(
          blocksOf(fieldOf(line, "message"), "tool_use"),
          fieldOf(line, "parent_tool_use_id")
        );
        break;
      case "user":
        for (const { tool_use_id: id } of blocksOf(
          fieldOf(line, "message"),
          "tool_result"
        )) {
          if (typeof id === "string") {
            ended.set(id, this.#calls.get(id));
            this.#calls.delete(id);
          }
        }
        break;
      default:
    }
    return ended;
  }

  /**
   * The calls a stored conversation stands inside, added to those known: for
   * a process whose keeper has let go the lines they began in. `records` are
   * its main thread's messages in order; the calls are those of its last steps
   * that no result answers.
   */
  readStored(records: readonly unknown[]): void {
    const answered = new Set<unknown>();
    for (const record of records.toReversed()) {
      const message = fieldOf(record, "message");
      const results = blocksOf(message, "tool_result");
      const calls = blocksOf(message, "tool_use");
      // The words before the last steps: what ran before them has ended.
      if (results.length + calls.length === 0) {
        return;
      }
      for (const { tool_use_id: id } of results) {
        answered.add(id);
      }
      this.#begin(
        calls.filter(({ id }) => !answered.has(id)),
        null,
        true
      );
    }
  }

  /** The hook a line says has ended: answers the call it changed, by its `tool_use` id, where that is known by then. */
  readHook(line: unknown): string | undefined {
    if (fieldOf(line, "subtype") !== "hook_response") {
      return;
    }
    const change = changeIn(
      fieldOf(line, "hook_event"),
      fieldOf(line, "stdout"),
      fieldOf(line, "stderr")
    );
    if (!change) {
      return;
    }
    this.#changes.push(change);
    const call = change.call === undefined ? undefined : this.said(change.call);
    if (!call) {
      return;
    }
    this.#hold(callAs(call, change.input, change.by));
    return call.id;
  }

  /**
   * Call `id` has run, with `input`: the call as it ran, where a hook changed
   * it or was said to; whether one is known to have (`isKnown`: the others
   * wait for {@link resultsChanged}); and whether Claude Code stores that
   * itself.
   */
  ran(
    id: string,
    input: unknown
  ): { call: NeutralToolUse; isKnown: boolean; isStored: boolean } | undefined {
    const held = this.said(id);
    if (!(held && isRecord(input))) {
      return;
    }
    const asMade = callAs(held, input, undefined);
    if (!asMade.changed) {
      this.#hold(asMade);
      return held.changed && { call: asMade, isKnown: true, isStored: true };
    }
    const at = this.#changes.findLastIndex((one) => ranAs(one, input));
    const [change] = at < 0 ? [] : this.#changes.splice(at, 1);
    const call = callAs(held, input, change?.by ?? held.changed?.by);
    const isKnown = change !== undefined || held.changed !== undefined;
    if (isKnown) {
      this.#hold(call);
    } else {
      this.#unsaid.set(id, call);
    }
    return { call, isKnown, isStored: change?.isStored === true };
  }

  /** The calls whose results `line` holds that Claude Code says a hook changed (`input_changed`, said from a version between 2.1.329 and 2.1.345 on) and no hook was seen to, as they ran; before {@link read} lets them go. */
  resultsChanged(line: unknown): NeutralToolUse[] {
    const meta = fieldOf(line, "tool_result_meta");
    return (Array.isArray(meta) ? meta : []).flatMap((entry: unknown) => {
      const id = fieldOf(entry, "id");
      const call = typeof id === "string" ? this.#unsaid.get(id) : undefined;
      if (!call) {
        return [];
      }
      this.#unsaid.delete(call.id);
      return fieldOf(entry, "input_changed") === true ? [call] : [];
    });
  }

  /** Call `id` as it stands, while it runs. */
  said(id: string): NeutralToolUse | undefined {
    const call = this.#calls.get(id);
    return (
      call && {
        type: "tool_use",
        id,
        name: call.name,
        input: call.input,
        ...(call.changed ? { changed: call.changed } : {}),
      }
    );
  }

  /** The call that started the subagent whose call `id` is; undefined for one of the main thread's. */
  parentOf(id: string): string | undefined {
    return this.#calls.get(id)?.parent;
  }

  /** A running call, as `said` now has it. */
  #hold({ changed, id, input }: NeutralToolUse): void {
    const held = this.#calls.get(id);
    if (held) {
      this.#calls.set(id, { ...held, changed, input });
    }
  }

  #begin(
    calls: readonly Record<string, unknown>[],
    parent: unknown,
    began = false
  ): void {
    for (const { id, input, name } of calls) {
      if (typeof id === "string" && typeof name === "string") {
        this.#calls.set(id, {
          began: began || !RUN_AS_TASKS.has(name),
          input,
          main: parent === null,
          name,
          ...(typeof parent === "string" ? { parent } : {}),
        });
      }
    }
  }

  /** A shell command's task began, or the tasks in the background changed: the CLI's whole list each time. */
  #readTask(line: unknown): void {
    const subtype = fieldOf(line, "subtype");
    if (subtype === "task_started") {
      const id = fieldOf(line, "tool_use_id");
      const taskId = fieldOf(line, "task_id");
      const call = typeof id === "string" ? this.#calls.get(id) : undefined;
      if (typeof id === "string" && typeof taskId === "string" && call) {
        this.#calls.set(id, { ...call, began: true, taskId });
        const command = call.main ? commandOf(call) : undefined;
        if (command !== undefined) {
          this.#tasks.set(taskId, command);
        }
      }
    } else if (subtype === "background_tasks_changed") {
      const tasks = fieldOf(line, "tasks");
      const running = new Set<unknown>([
        ...(Array.isArray(tasks) ? tasks : []).map((task: unknown) =>
          fieldOf(task, "task_id")
        ),
        ...[...this.#calls.values()].map((call) => call.taskId),
      ]);
      for (const taskId of this.#tasks.keys()) {
        if (!running.has(taskId)) {
          this.#tasks.delete(taskId);
        }
      }
    }
  }

  /** The main thread's newest call running. */
  newest(): ({ id: string } & RunningCall) | undefined {
    const found = [...this.#calls].findLast(([, call]) => call.main);
    return found && { id: found[0], ...found[1] };
  }

  /** The main thread's calls running now, oldest first. */
  main(): RunningCall[] {
    return [...this.#calls.values()].filter((call) => call.main);
  }

  /** The shell commands the main thread's calls run now. */
  shells(): RunningShell[] {
    return [...this.#calls.values()].flatMap((call) => {
      const command = call.main ? commandOf(call) : undefined;
      return command === undefined
        ? []
        : [{ command, ...(call.taskId ? { taskId: call.taskId } : {}) }];
    });
  }

  /** The command shell task `taskId` runs; undefined for one not seen to start. */
  commandOfTask(taskId: string): string | undefined {
    return this.#tasks.get(taskId);
  }
}
