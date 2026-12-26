<script lang="ts">
  import { settingsViewWords as words } from "@cawco/core/words/settings-view";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * The project's Settings view (ProjectPage's `settings` tab, JOURNEY.md
   * spec 3): the project's settings, mounted inside the project page's
   * pane, which gives it the page's side edges and its scroller as it
   * gives every view. Fed by ProjectSettings (the hub's record and its
   * reads, settings-hub.svelte.ts); props in, events out. Its peer sections (SettingsSection),
   * each one white card holding its heading and settings, stand in two
   * columns of cards (`COLUMNS`), so every one shows in the first screen:
   * Task sync, Account & usage limits, Repository & Git for a code project,
   * Run environments, Decision rules, and Session review. A section still reading draws its own
   * skeleton, one whose read failed its alert with Try again, and the
   * hub's being out of reach stands over them all.
   */
  import {
    Alert,
    AlertAction,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import type { PieceBones } from "#lib/components/ui/skeleton/bones/draw.js";
  import projectsSettingsAccountBones from "#lib/components/ui/skeleton/bones/projects-settings-account.bones.json";
  import projectsSettingsGitBones from "#lib/components/ui/skeleton/bones/projects-settings-git.bones.json";
  import projectsSettingsPlacesBones from "#lib/components/ui/skeleton/bones/projects-settings-places.bones.json";
  import projectsSettingsReviewBones from "#lib/components/ui/skeleton/bones/projects-settings-review.bones.json";
  import projectsSettingsTasksBones from "#lib/components/ui/skeleton/bones/projects-settings-tasks.bones.json";
  import projectsSettingsWaitsBones from "#lib/components/ui/skeleton/bones/projects-settings-waits.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { IconCloudCross, IconRefresh } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";
  import AccountColumn from "./AccountColumn.svelte";
  import {
    type ChangeKey,
    type KeyAsk,
    type PlacesProps,
    SECTION_READS,
    type SectionId,
    type SetupConnection,
    type StageId,
    sectionStates,
    type TieSetup,
  } from "./changes";
  import PlacesList from "./PlacesList.svelte";
  import RepoGit from "./RepoGit.svelte";
  import SessionReview from "./SessionReview.svelte";
  import SettingsSection from "./SettingsSection.svelte";
  import TasksEnter from "./TasksEnter.svelte";
  import WhatWaits from "./WhatWaits.svelte";

  let {
    record,
    loading = [],
    readFailed = {},
    pending = [],
    refused = {},
    syncing = false,
    movingPlaceId = null,
    flow = null,
    setup,
    keys,
    onaddkey,
    onflow,
    onchange,
    onretry,
    onreread,
    onsync,
    onplace,
    onaddplace,
    hrefOf,
  }: Omit<PlacesProps, "pending" | "refused" | "movingPlaceId" | "flow"> & {
    /** The step open under a place's row, or none. */
    flow?: PlacesProps["flow"];
    /** What the tie's setup reads from the hub. */
    setup: TieSetup;
    /** The fleet's sign-ins that hold a key a large-file server takes. */
    keys: SetupConnection[];
    onaddkey: (ask: KeyAsk) => Promise<{ name: string } | { refused: string }>;
    /** Stages still being read: each draws skeleton wells, never a default value. */
    loading?: StageId[];
    /** Stages whose read failed, with the hub's words: an alert with Try again stands in place of each section that reads them. */
    readFailed?: Partial<Record<StageId, string>>;
    /** Acts still running (a place being added). A choice is never pending: `record` carries it from the press (changes.ts `withAsked`). */
    pending?: ChangeKey[];
    /** Changes the hub refused, with its words: the hub's value is back, the words under that control with Try again. */
    refused?: Partial<Record<ChangeKey, string>>;
    /** A sync now running (Task sync's heading goes live). */
    syncing?: boolean;
    /** The place whose Move is running (Run environments' heading goes live, its row says Moving). */
    movingPlaceId?: string | null;
    onreread: (stage: StageId) => void;
    onsync: () => void;
  } = $props();

  const baseStates = $derived(
    sectionStates(record, { sync: syncing, movingPlaceId })
  );

  const asOfAge = $derived(formatDistanceToNow(new Date(record.asOf)));

  /** Each section's bones. */
  const SECTION_BONES: Record<SectionId, PieceBones> = {
    tasks: projectsSettingsTasksBones,
    places: projectsSettingsPlacesBones,
    git: projectsSettingsGitBones,
    account: projectsSettingsAccountBones,
    waits: projectsSettingsWaitsBones,
    review: projectsSettingsReviewBones,
  };
  /** A section's stage still being read, if any: its skeleton stands. */
  const loadingOf = (section: SectionId): boolean =>
    SECTION_READS[section].some((stage) => loading.includes(stage));
  /** A section's stage whose read failed, with the hub's words: its alert stands. */
  const failedOf = (
    section: SectionId
  ): { stage: StageId; reason: string } | null => {
    for (const stage of SECTION_READS[section]) {
      const reason = readFailed[stage];
      if (reason) {
        return { stage, reason };
      }
    }
    return null;
  };
  const stateOf = (section: SectionId) => {
    if (loadingOf(section)) {
      return "settled";
    }
    return failedOf(section) ? "fault" : baseStates[section];
  };

  /** Said to a screen reader as a section starts or stops something; a pick says itself on its own control. */
  const announcementOf = (section: SectionId): string => {
    if (loadingOf(section)) {
      return words.sectionLoading(words.sections[section]);
    }
    if (failedOf(section)) {
      return "";
    }
    if (
      section === "tasks" &&
      (syncing || record.tie?.sync.kind === "syncing")
    ) {
      return words.tasks.syncing;
    }
    if (section === "places" && movingPlaceId !== null) {
      return words.places.moving;
    }
    return "";
  };

  /**
   * The sections as they stand: two columns, each an independent stack of
   * cards at their own heights, so a card opening in one leaves the other
   * column as it was. Which card stands in which column is chosen so the
   * two end nearly level at rest. Under the two-column width the columns
   * give way and every card stands one under another in this order.
   * Repository & Git only for code.
   */
  /** The columns' row stands at its full width, where each column is as wide as its widest option row (measured with the house's frame observer). */
  let full = $state(false);
  const measureFull = frameSize(
    (node: HTMLElement) =>
      node.clientWidth >=
      Number.parseFloat(getComputedStyle(node).maxWidth) - 1,
    (next: boolean) => {
      full = next;
    }
  );
  const COLUMNS = $derived.by<{ left: SectionId[]; right: SectionId[] }>(() => {
    // Session review, the shortest card, closes the column the others
    // leave shorter.
    if (!record.holdsCode) {
      return {
        left: ["tasks", "places", "review"],
        right: ["account", "waits"],
      };
    }
    // At full width the folders sit over Decision rules, the account under
    // the repository; narrower, the taller tiles and the roster's one card a
    // row level the columns the other way round.
    return full
      ? {
          left: ["tasks", "git", "account"],
          right: ["places", "waits", "review"],
        }
      : {
          left: ["tasks", "git", "places"],
          right: ["account", "waits", "review"],
        };
  });
</script>

{#snippet sectionReadFailed(section: SectionId, stage: StageId, reason: string)}
  <Alert variant="destructive">
    <AlertTitle>
      {words.readFailedTitle(words.sections[section])}
    </AlertTitle>
    <AlertDescription
      ><span class="wrap-anywhere">{reason}</span></AlertDescription
    >
    <AlertAction>
      <TryAgain
        reads
        disabled={!record.hubReachable}
        icon={IconRefresh}
        label={words.tryAgain}
        onclick={() => onreread(stage)}
        size="sm"
        variant="neutral"
      />
    </AlertAction>
  </Alert>
{/snippet}

{#snippet waitsActs()}
  <!-- What acts on all of Decision rules: the way to the fleet's defaults,
       drawn as a press at rest, at the head's own height (its xs). -->
  <Button
    href={hrefOf("fleetDecides")}
    label={words.waits.fleetChoices}
    size="xs"
    variant="neutral"
  />
{/snippet}

{#snippet repoLink()}
  <!-- The project's repository on the card title's line: a fact that opens
       where it lives, so it takes no row of its own. -->
  {const [first, ...rest] = $derived(record.repos)}
  {#if first}
    <a
      class="ms-auto min-w-0 truncate text-tx-2 underline-offset-2 type-code hover:text-tx hover:underline"
      href={first.url}
      rel="noreferrer"
      target="_blank">{first.owner}/{first.name}</a
    >{#if rest.length > 0}<span class="text-tx-2 type-meta">
        +{rest.length}</span
      >{/if}
  {/if}
{/snippet}

{#snippet card(section: SectionId)}
  {const state = $derived(stateOf(section))}
  {const failed = $derived(failedOf(section))}
  <SettingsSection
    actions={section === "waits" && record.whoDecides.unread === null
      ? waitsActs
      : undefined}
    fact={section === "git" && record.repos.length > 0 ? repoLink : undefined}
    announcement={announcementOf(section)}
    id={section}
    {state}
    stateWords={words.stageState[state]}
    title={words.sections[section]}
  >
    {#if failed && !loadingOf(section)}
      {@render sectionReadFailed(section, failed.stage, failed.reason)}
    {:else}
      <!-- A section still reading stands as its piece's captured skeleton. -->
      <SkeletonOf
        label={waitWords.settings}
        loading={loadingOf(section)}
        bones={SECTION_BONES[section]}
        place="projects:settings-{section}"
      >
        {#if section === "tasks"}
          <TasksEnter
            {hrefOf}
            {onchange}
            {onretry}
            {onsync}
            {pending}
            {record}
            {refused}
            {setup}
            {syncing}
          />
        {:else if section === "places"}
          <PlacesList
            {flow}
            {hrefOf}
            {movingPlaceId}
            {onaddplace}
            {onchange}
            {onflow}
            {onplace}
            {onretry}
            {pending}
            {record}
            {refused}
          />
        {:else if section === "git"}
          <RepoGit
            {keys}
            {onaddkey}
            {onchange}
            {onretry}
            {pending}
            {record}
            {refused}
          />
        {:else if section === "review"}
          <SessionReview {onchange} {onretry} {pending} {record} {refused} />
        {:else if section === "account"}
          <AccountColumn
            {hrefOf}
            {onchange}
            {onretry}
            {pending}
            {record}
            {refused}
          />
        {:else}
          <WhatWaits
            {onchange}
            onreread={() => onreread("waits")}
            {onretry}
            {pending}
            {record}
            {refused}
          />
        {/if}
      </SkeletonOf>
    {/if}
  </SettingsSection>
{/snippet}

<!-- A view of the project page: its pane gives it the page's side edges and its scroller (ProjectPage `viewPane`, pane-inset `PANE_INSET`). -->
<section
  aria-label={words.viewLabel}
  class="@container/work-path flex w-full flex-col pt-groups pb-groups max-phone:py-groups"
  data-slot="project-settings"
>
  {#if !record.hubReachable}
    <div class="mb-groups max-w-278">
      <Alert variant="warning" icon={IconCloudCross}>
        <AlertDescription>
          {words.hubOutOfReach(asOfAge)}
        </AlertDescription>
      </Alert>
    </div>
  {/if}

  <!-- Every section's card in the first screen: the two columns side by
       side on the page's edge under the tabs, one gap between cards both
       ways; under the two-column width one card under another. -->
  <div
    class="flex max-w-278 min-w-0 flex-col gap-groups @min-[41rem]/work-path:flex-row @min-[41rem]/work-path:items-start"
    {@attach measureFull}
  >
    {#each [COLUMNS.left, COLUMNS.right] as column, at (at)}
      <div class="flex min-w-0 flex-1 basis-0 flex-col gap-groups">
        {#each column as section (section)}
          {@render card(section)}
        {/each}
      </div>
    {/each}
  </div>
</section>
