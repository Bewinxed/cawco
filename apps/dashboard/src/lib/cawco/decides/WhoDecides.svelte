<script lang="ts">
  /**
   * Who decides (build spec §3): every member as a card holding the kinds
   * it decides, read from the hub.
   *
   * A project's page leads with its bar (the fleet, then the project; its
   * Decisions trailing), then the head: the title, the lede counting the
   * kinds the project handed over itself with the way to put them all back,
   * and the legend for the tiles' scope glyphs. A hand-over writes the
   * project's decides.md; a kind handed to the fleet's own choice follows
   * the fleet again.
   *
   * The fleet's page is Configure's section, its cards on the recessed
   * ground under the section's title and purpose: every kind is the fleet's own,
   * so no scope glyph, legend or put-back; a hand-over writes the fleet's
   * table.
   *
   * Both heads end with Kinds of choice (its count beside its name), which
   * opens every kind and who decides it across the fleet in a popover hung
   * from it (KindsOfChoice); under the phone line it stands under the lede.
   *
   * Who marks the project's tasks done is one of the kinds (`done`): on
   * You, only you move a task to done.
   *
   * A read that failed stands in the page with the hub's words and Try
   * again; decides.md that doesn't read is said under the head, every kind
   * his until it does; so are the fleet's saved routes that don't read
   * (core `FleetDecides.routesUnread`), until a hand-over saves them.
   */
  import type { Member } from "@cawco/core/decides";
  import { configureWords } from "@cawco/core/words/configure";
  import { decidesWords } from "@cawco/core/words/decides";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import { CawLead } from "#lib/cawco/project/caw-lead.svelte.js";
  import { listTasks, type TaskSummary } from "#lib/cawco/project-tasks.js";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { boardStore } from "#lib/cawco/stores/board.svelte.js";
  import { projectsStore } from "#lib/cawco/stores/projects.svelte.js";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import decisionsRosterMemberBones from "#lib/components/ui/skeleton/bones/decisions-roster-member.bones.json";
  import decisionsWhoCrumbsBones from "#lib/components/ui/skeleton/bones/decisions-who-crumbs.bones.json";
  import decisionsWhoHeadBones from "#lib/components/ui/skeleton/bones/decisions-who-head.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { WhoDecides } from "./decides.svelte";
  import KindsOfChoice from "./KindsOfChoice.svelte";
  import { ROSTER_COLS, ROSTER_GRID } from "./Roster.svelte";
  import WhoCrumbs from "./WhoCrumbs.svelte";
  import WhoHead from "./WhoHead.svelte";
  import WhoRoster from "./WhoRoster.svelte";

  let { projectId }: { projectId: string | null } = $props();

  const section = sectionOf("decides");

  const who = new WhoDecides(untrack(() => projectId));
  $effect(() => {
    untrack(() => who.load());
  });

  /** The project's tasks, for Caw's status in his settings. */
  let tasks = $state<TaskSummary[]>([]);
  // Caw's switch, harness and model in his settings are the project's (CawLead).
  if (untrack(() => projectId) !== null) {
    who.lead = new CawLead({
      id: () => projectId ?? "",
      project: () => project ?? null,
      machinesOnline: () => boardStore.onlineMachines.length > 0,
      tasks: () => tasks,
      reading: () => false,
    });
    $effect(() => {
      const id = projectId;
      if (id !== null) {
        listTasks(id)
          .then(({ tasks: listed }) => {
            tasks = listed;
          })
          .catch(() => {
            // His status reads without them: due work isn't counted.
          });
      }
    });
  }

  const project = $derived(
    projectId === null
      ? undefined
      : projectsStore.projects.find((one) => one.id === projectId)
  );
  /** The project's name as the page says it; empty until the hub's list has it, while the page waits. */
  const name = $derived(project?.name ?? "");
  /** Read, and on a project's page its name known. */
  const ready = $derived(
    who.read.state === "read" && (projectId === null || project !== undefined)
  );
  const facts = (member: Member) => who.facts(member, project);
  /** Projects' names by their ids, for what waits under a kind. */
  const named = (ids: string[]) =>
    ids.map(
      (id) => projectsStore.projects.find((one) => one.id === id)?.name ?? id
    );
  const projectHref = $derived(
    projectId === null ? "" : `/project/${encodeURIComponent(projectId)}`
  );
</script>

{#snippet roster()}
  {#if who.read.state === "failed"}
    <RowFault again={() => who.load()} reason={who.read.reason} />
  {:else}
    <!-- Each member's card waits as the roster's own grid of them, Add a
         member's cell with them. -->
    <SkeletonOf
      label={waitWords.members}
      bones={decisionsRosterMemberBones}
      count={who.members.length + 1}
      grid={ROSTER_GRID}
      loading={!ready}
      place={`decisions:roster:${projectId ?? "fleet"}`}
    >
      <div class="flex flex-col gap-space-4">
        {#if who.routesUnread}
          <Alert role="status" variant="warning">
            <AlertDescription>{decidesWords.routesUnread}</AlertDescription>
          </Alert>
        {/if}
        {#if who.problems.length > 0}
          <p class="type-meta text-danger text-pretty" role="alert">
            {decidesWords.fileProblems(who.problems.join(" "))}
          </p>
        {/if}
        <WhoRoster
          {facts}
          project={projectId === null ? null : name}
          settings
          {who}
        />
      </div>
    </SkeletonOf>
  {/if}
{/snippet}

<svelte:head>
  {#if projectId === null}
    <title>{configureWords.documentTitle(section.label)}</title>
  {:else if project}
    <title>{decidesWords.title(name)} · CawCo</title>
  {/if}
</svelte:head>

{#if projectId === null}
  <!-- Configure's section, its cards straight on the recessed ground: the
       section template's raised body would hold them card in card. -->
  <div
    class="flex min-h-0 min-w-0 flex-auto flex-col overflow-y-auto bg-bg-2 px-space-4 py-space-2"
  >
    <!-- The roster's columns, which its skeleton's grid reads too. -->
    <div
      class="flex max-w-245 min-w-0 flex-col gap-space-4 py-space-6"
      style:--roster-cols={ROSTER_COLS}
    >
      <div
        class="grid min-w-0 grid-cols-(--head-cols) items-start gap-x-space-4 gap-y-space-3 max-phone:grid-cols-1"
        style:--head-cols="minmax(0, 1fr) auto"
      >
        <!-- No head of its own: the rail, or the phone's bar, names the
             section (DESIGN.md, Layout); its purpose opens the page. -->
        <p class="m-0 min-w-0 text-pretty" data-slot="lead">
          {section.purpose}
        </p>
        <KindsOfChoice {named} {who} />
      </div>
      {@render roster()}
    </div>
  </div>
{:else}
  <div
    class="min-w-0 flex-auto overflow-y-auto pt-space-4 pr-space-6 pb-space-6 pl-space-6 max-desk:px-space-4 max-phone:py-space-4"
  >
    <div class="flex flex-col gap-space-4" style:--roster-cols={ROSTER_COLS}>
      <SkeletonOf
        label={waitWords.project}
        loading={!project}
        bones={decisionsWhoCrumbsBones}
        place={`decisions:who-crumbs:${projectId}`}
      >
        <WhoCrumbs href={projectHref} {name} />
      </SkeletonOf>
      <div
        class="grid min-w-0 grid-cols-(--head-cols) items-start gap-x-space-4 gap-y-space-3 max-phone:grid-cols-1"
        style:--head-cols="minmax(0, 1fr) auto"
      >
        <SkeletonOf
          label={waitWords.whoDecides}
          loading={!ready}
          bones={decisionsWhoHeadBones}
          place={`decisions:who-head:${projectId}`}
        >
          <WhoHead
            asking={who.asking !== null}
            {name}
            onputback={() => who.useFleet(who.own)}
            own={who.own}
          />
        </SkeletonOf>
        <KindsOfChoice {named} {who} />
      </div>
      {@render roster()}
    </div>
  </div>
{/if}
