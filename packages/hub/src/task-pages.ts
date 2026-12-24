/**
 * `task_read`'s list a page at a time (task-tools.ts): open work first, the
 * closed after it, so what an orchestrator acts on is on the first page and
 * every other task is a cursor away. A cursor is the place of the last task
 * its page showed, not a count, so a task filed, moved or closed between
 * two pages neither repeats nor hides another.
 */

import { fitItems, TOOL_ANSWER_CHARS } from "@cawco/core/prompt-budget";
import type { TaskSummary } from "@cawco/core/task-views";
import type { StageKind } from "@cawco/core/views";
import { problem } from "elysia";
import { z } from "zod";
import { byRank } from "./tasks";

/** The most tasks one page holds. */
// @limit measured: a page; next_cursor rides the answer. 50 tasks of this project's 781 are at most 12,200 characters in words (2026-12-25), the size of a list_sessions or artifact_list page
export const TASK_PAGE = 50;

/** What a page leaves for the lines around its tasks: the stages, the counts, the cursor. */
// @limit measured: 1,232 characters around the tasks of this project's five stages as JSON, 560 in words (2026-12-25); twice over, for a project with more
const FRAME_CHARS = 3000;

/** Where a task stands in the list. */
const PLACE = z.object({
  group: z.number(),
  number: z.number(),
  path: z.string(),
  rank: z.string().nullable(),
});
type Place = z.infer<typeof PLACE>;

/** A stage's turn in the list: what waits on the person, what is under way, what is to do (a stage the project lacks with it), what waits on something outside, what is closed. */
const GROUP: Record<StageKind, number> = {
  you: 0,
  active: 1,
  todo: 2,
  waiting: 3,
  done: 4,
  dropped: 4,
};
const groupOf = (kind: StageKind | null): number => GROUP[kind ?? "todo"];

const placeOf = ({ kind, number, path, rank }: TaskSummary): Place => ({
  group: groupOf(kind),
  number,
  path,
  rank,
});

/** The list's one order: by group, then as the board ranks them; 0 for one task's place against itself, so a page starts past its cursor. */
const byPlace = (a: Place, b: Place): number =>
  a.group - b.group || (a.path === b.path ? 0 : byRank(a, b));

const cursorOf = (task: TaskSummary): string =>
  Buffer.from(JSON.stringify(placeOf(task)), "utf8").toString("base64url");

/** The place a cursor stands at, or undefined for text that is no cursor of this list. */
const placeAt = (cursor: string): Place | undefined => {
  try {
    return PLACE.safeParse(
      JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
    ).data;
  } catch {
    // Not JSON, so no cursor: the caller refuses it.
  }
};

/** A page of the list, beside how many tasks the whole of it holds. */
export interface TaskPage {
  /** How many of the list's tasks stand in each stage, in the list's order. */
  counts: { count: number; stage: string }[];
  has_more: boolean;
  /** What `cursor` takes for the page after this one; null on the last. */
  next_cursor: string | null;
  /** How many tasks the whole list holds, every page. */
  total: number;
}

/**
 * The page of `tasks` after `cursor`: {@link TASK_PAGE} of them at most, and
 * no more than a tool's answer holds at `size` characters each.
 */
export const taskPage = (
  tasks: readonly TaskSummary[],
  cursor: string | undefined,
  size: (task: TaskSummary) => number
) => {
  const sorted = tasks
    .map((task) => ({ place: placeOf(task), task }))
    .toSorted((a, b) => byPlace(a.place, b.place));
  const after = cursor ? placeAt(cursor) : undefined;
  if (cursor && !after) {
    return problem(400, {
      code: "task-list-cursor-unknown",
      detail: `"${cursor}" is not a cursor task_read gave: pass the next_cursor of the same list (same filters), or none for its first page.`,
    });
  }
  const rest = after
    ? sorted.filter(({ place }) => byPlace(place, after) > 0)
    : sorted;
  const shown = fitItems(
    rest.slice(0, TASK_PAGE).map(({ task }) => task),
    TOOL_ANSWER_CHARS - FRAME_CHARS,
    size
  );
  const last = shown.at(-1);
  const more = shown.length < rest.length;
  const page: TaskPage = {
    counts: [...Map.groupBy(sorted, ({ task }) => task.stage)].map(
      ([stage, held]) => ({ count: held.length, stage })
    ),
    has_more: more,
    next_cursor: more && last ? cursorOf(last) : null,
    total: sorted.length,
  };
  return { page, shown };
};
