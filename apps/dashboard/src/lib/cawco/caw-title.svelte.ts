/**
 * A project's Caw's title as the page's stores hold the fleet (caw-title.ts
 * `cawTitle`): the board's rows, the projects and the asks waiting on the
 * person.
 */

import { type CawTitleFor, cawTitle, type WaitingAsk } from "./caw-title";
import type { BoardRow } from "./links";
import { asksStore } from "./stores/asks.svelte";
import { boardStore } from "./stores/board.svelte";
import { projectsStore } from "./stores/projects.svelte";

/** The asks waiting on the person, as a Caw's title reads them. */
const waiting = (): WaitingAsk[] =>
  asksStore.blocked.map((one) => ({
    instanceId: one.instanceId,
    raisedAt: one.request.raisedAt,
    summary: one.request.presentation.summary,
  }));

/** What `row` is on now when it is its project's Caw, named where `as` says; null for any other session. */
export const cawTitleOf = (
  row: BoardRow,
  as: CawTitleFor = "name"
): string | null =>
  cawTitle(
    row,
    {
      asks: waiting,
      byId: boardStore.instanceIndex.byId,
      project: (id) => projectsStore.project(id) ?? undefined,
      rows: boardStore.runningInstances,
    },
    as
  );
