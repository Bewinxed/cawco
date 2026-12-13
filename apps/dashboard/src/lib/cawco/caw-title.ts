/**
 * What a project's Caw is called wherever its name stands: its row in the
 * sidebar and every other list (home-state `instanceTitle`), its tab
 * (session-name.ts `sessionName`, and the name the layout's server serves
 * it with), its card and its chips (session-names.svelte.ts
 * `sessionTitle`), and the head of a Needs you card for its ask
 * (home-state `askerTitle`). Its mark says it is Caw and its project says
 * whose, so the words say what it is on now (the owner's pick, 2026-12-13):
 * a bare "Caw" tells the person nothing. Its own panel head on the project
 * page names it as Caw, as before.
 */

import { resolveSessionTitle } from "@cawco/core/title";
import { sidebarWords } from "@cawco/core/words/sidebar";
import { epochOf } from "./board.svelte";
import { isLive } from "./landing";
import type { BoardRow } from "./links";
import type { ProjectRow } from "./projects";

/** An ask waiting on the person: the session that asked, its summary, when. */
export interface WaitingAsk {
  instanceId: string;
  raisedAt: number | undefined;
  summary: string;
}

/** What a Caw's title is read from: the fleet's rows and its open asks. */
export interface CawFleet {
  /** Read only for a Caw with no focus and no work running. */
  asks: () => readonly WaitingAsk[];
  byId: ReadonlyMap<string, BoardRow>;
  project: (id: string) => ProjectRow | undefined;
  rows: readonly BoardRow[];
}

/**
 * Where the name stands: `name` wherever it names the session; `asker`
 * over its own ask, whose question the card says beneath it, so the name
 * skips the ask step and falls back to the project's name.
 */
export type CawTitleFor = "name" | "asker";

/** Whether session `id` is `top` or sits under it, at any depth. */
const within = (id: string, top: string, byId: CawFleet["byId"]): boolean => {
  const seen = new Set<string>();
  let at: string | null | undefined = id;
  while (at && !seen.has(at)) {
    if (at === top) {
      return true;
    }
    seen.add(at);
    at = byId.get(at)?.parentInstanceId;
  }
  return false;
};

/**
 * What `row` is on now when it is its project's Caw, the first of:
 *
 * - its own focus: the title it set (the hub's instructions to it,
 *   delegation-tools.ts `CAW_TITLE`), or the person's rename; a title that
 *   says only "Caw" or the project's name is no focus;
 * - the work it runs: its newest running delegate's title (a task's
 *   attempt is one);
 * - the newest ask of its, or of its delegates, waiting on the person
 *   (not `for` `asker`);
 * - the project's newest task (core `ProjectRow.newestTask`);
 * - with none of them, that it is free for an ask (`sidebarWords.cawFree`);
 *   `for` `asker`, the project's name.
 *
 * Null for any other session, which keeps its own title.
 */
export const cawTitle = (
  row: BoardRow,
  fleet: CawFleet,
  as: CawTitleFor = "name"
): string | null => {
  const project = row.projectId ? fleet.project(row.projectId) : undefined;
  if (project?.conversationInstanceId !== row.id) {
    return null;
  }
  const own = row.title?.trim() ?? "";
  const said = own.toLocaleLowerCase();
  if (
    own &&
    (row.titleSource === "owner" ||
      (said !== "caw" && said !== project.name.trim().toLocaleLowerCase()))
  ) {
    return own;
  }
  const [running] = fleet.rows
    .filter(
      (one) =>
        one.id !== row.id && isLive(one) && within(one.id, row.id, fleet.byId)
    )
    .sort((a, b) => epochOf(b, "createdAt") - epochOf(a, "createdAt"));
  if (running) {
    return resolveSessionTitle({
      title: running.title,
      cwd: running.cwd,
      id: running.id,
    });
  }
  if (as === "asker") {
    return project.newestTask ?? project.name;
  }
  const [asked] = fleet
    .asks()
    .filter((one) => within(one.instanceId, row.id, fleet.byId))
    .sort((a, b) => (b.raisedAt ?? 0) - (a.raisedAt ?? 0));
  if (asked) {
    return asked.summary;
  }
  return project.newestTask ?? sidebarWords.cawFree;
};
