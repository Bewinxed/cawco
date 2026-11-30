<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { routinesWords as words } from "@cawco/core/words/routines";
  import { type ComponentProps, untrack } from "svelte";
  import { hubSeam } from "#lib/cawco/hub-live.js";
  import {
    type RoutinesPage,
    readRoutinesPage,
  } from "#lib/cawco/routines/routines-api.js";
  import { needsStore } from "#lib/cawco/stores/needs.svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import viewsRoutinesBones from "#lib/components/ui/skeleton/bones/views-routines.bones.json";
  import viewsRoutinesEmptyBones from "#lib/components/ui/skeleton/bones/views-routines.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconClock } from "#lib/icons.js";
  import { failureWords as message } from "#lib/platform/hub-read.js";
  import { reveal } from "#lib/platform/motion/curves.svelte.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import RoutinesBoard from "./RoutinesBoard.svelte";

  /**
   * A project's routines page as the hub answers it (routines-api), drawn
   * by RoutinesBoard: read on arrival and on every reconnect, again when
   * the actions waiting on you change, when the tab comes back, after each
   * of the board's own row actions, and every few seconds while a run goes.
   * Until the first read lands it stands as the board's captured skeleton
   * (SkeletonOf, `views-routines`), in the shape this project's board last
   * landed in.
   */

  let {
    project,
    starters,
    canTalk,
    cawProblem = null,
    blocks,
    viewItems,
    onform,
    lead,
    sitDown,
    standing = $bindable(false),
  }: Omit<
    ComponentProps<typeof RoutinesBoard>,
    "page" | "now" | "read"
  > = $props();

  // --- the hub's page, and what keeps it live -------------------------------------

  /** The hub this page reads: the live client's, or a states file's stand-in. */
  const hub = hubSeam();
  /** The page as the hub last answered it; null until the first read lands. */
  let page = $state<RoutinesPage | null>(null);
  /** Why the last read failed, while nothing has been read. */
  let problem = $state<string | null>(null);
  /** Reads so far: only the newest one's answer is kept. */
  const reads = newestRead();
  async function read() {
    const { id } = project;
    const newest = reads.next();
    try {
      const next = await readRoutinesPage(id, hub.client);
      if (id === project.id && newest()) {
        page = next;
        problem = null;
      }
    } catch (error) {
      if (id === project.id && newest()) {
        problem = message(error);
      }
    }
  }

  // On arrival, on every reconnect, and for another project (its page
  // stands as the skeleton until its own read lands).
  let readFor = "";
  let pageOf = "";
  $effect(() => {
    const { id } = project;
    if (hub.state !== "connected") {
      readFor = "";
      return;
    }
    if (readFor !== id) {
      readFor = id;
      untrack(() => {
        if (pageOf !== id) {
          pageOf = id;
          page = null;
          problem = null;
        }
        read();
      });
    }
  });
  // An action waiting on you comes or goes: the page is read again.
  const waitingIds = $derived(
    needsStore.actions.map((action) => `${action.id}:${action.state}`).join()
  );
  let seen: string | null = null;
  $effect(() => {
    const now = waitingIds;
    if (seen !== null && now !== seen) {
      untrack(() => read());
    }
    seen = now;
  });
  // Another hand may have changed it while the tab was away.
  $effect(() => {
    const back = () => {
      if (document.visibilityState === "visible") {
        detach(read(), "read");
      }
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  });

  /** The schedule strips' now: it moves on with the minute. */
  let now = $state(Date.now());
  $effect(() => {
    const minute = setInterval(() => {
      now = Date.now();
    }, 60_000);
    return () => clearInterval(minute);
  });
</script>

<div class="flex min-h-0 flex-auto flex-col">
  {#if page === null && problem !== null}
    <div class="max-w-measure" in:reveal>
      <EmptyState
        icon={IconClock}
        line={words.unavailableLine(project.name, problem)}
        title={words.unavailable}
      >
        {#snippet action()}
          <Button onclick={read} variant="outline">{words.retry}</Button>
        {/snippet}
      </EmptyState>
    </div>
  {:else}
    <SkeletonOf
      count={page?.routines.length}
      loading={page === null}
      bones={viewsRoutinesBones}
      empty={viewsRoutinesEmptyBones}
      place="views:routines:{project.id}"
      typical={{ count: 3 }}
    >
      {#if page}
        <RoutinesBoard
          {blocks}
          {canTalk}
          {cawProblem}
          {lead}
          {now}
          {onform}
          {page}
          {project}
          {read}
          {sitDown}
          bind:standing
          {starters}
          {viewItems}
        />
      {/if}
    </SkeletonOf>
  {/if}
</div>
