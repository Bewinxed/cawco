<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * Where a project's work runs, asked of the person, joined to the hub: the
   * question's form (PlaceAsk) over the fleet's machines, opened on the
   * folder a session suggested or the one machine that fits, and the copy
   * its answer starts. `card` draws it whole, its question over it, as a
   * project's board asks it while the project is set up; without it the
   * form alone stands, under a row of Needs you that says the question.
   */
  import { machineLabel } from "@cawco/core/machine-names";
  import { MOVE_JOB_STEPS, moveSize } from "@cawco/core/move";
  import { stepWords } from "@cawco/core/words/project-details";
  import { onDestroy, untrack } from "svelte";
  import { cancelMove, retryMove } from "../move.svelte";
  import { paneFleet } from "../preview/pane-fleet";
  import type { ProjectRow } from "../projects";
  import { boardStore } from "../stores/board.svelte";
  import { movesStore } from "../stores/moves.svelte";
  import {
    addProjectPlace,
    makeNewFolder,
    previewNewFolder,
    previewProjectPlace,
  } from "../stores/projects.svelte";
  import PlaceAsk, { type PlaceCopy } from "./PlaceAsk.svelte";
  import { PlaceAskDraft } from "./place-ask.svelte";

  let {
    project,
    fits = null,
    card = false,
    disabled = false,
  }: {
    project: ProjectRow;
    /** The machines the waiting work could run on, by id (hub place-question.ts `fits`); null while nothing waits. */
    fits?: string[] | null;
    card?: boolean;
    disabled?: boolean;
  } = $props();

  const fleet = paneFleet();

  /** The machines the waiting work could run on, those online first; every one when none could, or nothing waits. */
  const machines = $derived.by(() => {
    const rows = boardStore.machines.map((row) => ({
      id: row.machineId,
      name: machineLabel(row.hostname),
      online: row.status === "online",
      os: row.os,
      home: row.home ?? "",
    }));
    const fitting = rows.filter((row) => fits?.includes(row.id) ?? true);
    // Online first: a folder is made only on one that is.
    return (fitting.length > 0 ? fitting : rows).toSorted(
      (a, b) => Number(b.online) - Number(a.online)
    );
  });

  const draft = untrack(() => {
    const online = machines.filter((one) => one.online);
    const suggested = project.suggestedPath ?? null;
    return new PlaceAskDraft(
      {
        previewExisting: (machineId, path) =>
          previewProjectPlace(project.id, machineId, path),
        previewNew: (machineId, path) =>
          previewNewFolder(project.id, machineId, path),
        connect: (machineId, path, joins) =>
          addProjectPlace(project.id, machineId, path, joins),
        make: (machineId, path, approved) =>
          makeNewFolder(project.id, machineId, path, approved),
      },
      project.name,
      {
        machineId:
          project.suggestedMachineId ??
          (online.length === 1 ? online[0].id : null),
        path: suggested,
      }
    );
  });
  onDestroy(() => draft.leave());

  const WORKING: ReadonlySet<string> = new Set(MOVE_JOB_STEPS);
  /** The project's copy on its way, or stopped, whichever screen started it. */
  const job = $derived(
    movesStore.moves.findLast(
      (one) =>
        one.projectId === project.id &&
        (WORKING.has(one.stage) || one.stage === "failed")
    )
  );
  const nameOf = (machineId: string): string =>
    machines.find((one) => one.id === machineId)?.name ?? machineId;
  const copy = $derived.by((): PlaceCopy | null =>
    job
      ? {
          machine: nameOf(job.targetMachineId),
          progress:
            job.progress && job.progress.total > 0
              ? stepWords.copyProgress(
                  moveSize(job.progress.bytes),
                  moveSize(job.progress.total)
                )
              : null,
          failed: job.error
            ? {
                reason: job.error.message,
                details: job.error.detail ?? null,
              }
            : null,
        }
      : null
  );
</script>

<PlaceAsk
  {card}
  {copy}
  {disabled}
  {draft}
  folders={fleet.folders}
  {machines}
  oncalloff={() => {
    if (job) {
      detach(cancelMove(job.id), "call the copy off");
    }
  }}
  onretry={() => {
    if (job) {
      detach(retryMove(job.id), "retry the copy");
    }
  }}
  suggested={Boolean(project.suggestedPath)}
/>
