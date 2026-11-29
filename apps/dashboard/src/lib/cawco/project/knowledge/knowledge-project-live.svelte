<script lang="ts">
  /**
   * Project Kestrel's page as it ships, for its states files: the app's
   * shell with its one rail (the real Sidebar, its switch on Kestrel's
   * files), the project's bar and views strip, and Home the open view
   * (KnowledgeHome) in the page's pane. A file opened from Home or the rail
   * (FolderFile), or a workstream's task opened by its name (TaskPane),
   * stands beside the page in the split, which holds the whole page as
   * ProjectPage's does, so the card reaches the page's top; Home is then
   * the 404px column (Split `mainCap`), and under 900px the file is a page
   * of its own. On a phone the views' bar docks at the foot (ViewBar), its
   * folder opening the rail's sheet on the files.
   *
   * What the hub would hold is the mock's: Kestrel's tasks, asks and pages
   * (kestrel.fixtures.ts) and its folder and tasks (kestrel-hub.ts,
   * answered through the page's fetch). An option pressed waits as an answer to the hub does,
   * then the workstream it answered goes back to work.
   */
  import { knowledgeWorkWords } from "@cawco/core/words/knowledge-work";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { CawLead } from "#lib/cawco/project/caw-lead.svelte.js";
  import FolderFile from "#lib/cawco/project/FolderFile.svelte";
  import ProjectHead from "#lib/cawco/project/ProjectHead.svelte";
  import { PANE_INSET } from "#lib/cawco/project/pane-inset.js";
  import ViewBar from "#lib/cawco/project/ViewBar.svelte";
  import ViewTabs from "#lib/cawco/project/ViewTabs.svelte";
  import {
    folderFileHref,
    folderRawFile,
    stageLabel,
  } from "#lib/cawco/project-tasks.js";
  import Shell from "#lib/cawco/Shell.svelte";
  import Split from "#lib/cawco/side/Split.svelte";
  import TaskPane from "#lib/cawco/tasks/TaskPane.svelte";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import KnowledgeHome from "./KnowledgeHome.svelte";
  import {
    KESTREL_ID,
    KESTREL_NAME,
    KESTREL_ROW,
    KESTREL_STAGES,
    KESTREL_STAGES_VIEW,
    kestrelAsks,
    kestrelPages,
    kestrelTasks,
    kestrelTaskView,
  } from "./kestrel.fixtures";
  import { railFiles } from "./rail-files.svelte";
  import { clashPaths, livePaths, workstreamsOf } from "./workstreams";

  let {
    opened = null,
    openedTask = null,
    reviewShown = false,
    filesShown = false,
  }: {
    /** The file standing open beside Home as the page arrives. */
    opened?: string | null;
    /** The workstream's task standing open beside Home as the page arrives. */
    openedTask?: string | null;
    /** The open Word document's review pane stands open as the page arrives. */
    reviewShown?: boolean;
    /** On a phone, the rail's sheet stands open on Kestrel's files, as the views bar's Files opens it. */
    filesShown?: boolean;
  } = $props();

  $effect(() => {
    if (filesShown) {
      untrack(() => railFiles.ask(KESTREL_ID));
    }
  });

  /** The page's clock, as the minute moves it. */
  let now = $state(Date.now());
  $effect(() => {
    const ticking = setInterval(() => {
      now = Date.now();
    }, 1000);
    return () => clearInterval(ticking);
  });

  /** What was pressed open beside Home since; `undefined` while the page stands as it arrived. */
  let pressed = $state<
    { path: string | null; task: string | null } | undefined
  >(undefined);
  const openFile = $derived(pressed === undefined ? opened : pressed.path);
  const openTask = $derived(pressed === undefined ? openedTask : pressed.task);
  const openFileAt = (path: string) => {
    pressed = { path, task: null };
  };
  const closeSide = () => {
    pressed = { path: null, task: null };
  };

  /** What the mock hub holds: the asks answered, and when each answer landed. */
  let answered = $state<Record<string, number>>({});
  /** The answers on their way. */
  let sending = $state<Set<string>>(new Set());

  const started = Date.now();
  const tasks = $derived(
    kestrelTasks(started).map((task) => {
      const at = answered["ask-market-horizon"];
      return task.id === "tsk-12" && at !== undefined
        ? {
            ...task,
            kind: "active" as const,
            stage: "doing",
            needsYou: false,
            liveAttempt: true,
            attempts: [
              {
                ...task.attempts[0],
                endedAt: null,
                headline: null,
                instanceId: "sess-market-again",
                result: null,
                startedAt: at,
                state: "running" as const,
                waitedOn: [],
                workItemId: "item-market-again",
              },
            ],
          }
        : task;
    })
  );
  const asks = kestrelAsks(started);
  const workstreams = $derived(
    workstreamsOf({
      tasks,
      cawAsks: [],
      asksOf: (task) =>
        (asks[task.id] ?? []).filter(
          (ask) => answered[ask.request.requestId] === undefined
        ),
      waits: (task) => task.needsYou,
      stageLabel: (name) => KESTREL_STAGES[name] ?? stageLabel(name),
      pages: kestrelPages(started),
      now,
    })
  );
  // A file pressed in the rail opens beside Home, as the page opens one.
  $effect(() => railFiles.opener(KESTREL_ID, openFileAt));
  // The rail reads what the running and clashing work touches, as the page tells it.
  $effect(() => {
    const touched = { live: livePaths(tasks), clash: clashPaths(tasks) };
    untrack(() => railFiles.touch(KESTREL_ID, touched));
  });

  const lead = new CawLead({
    id: () => KESTREL_ID,
    machinesOnline: () => true,
    project: () => KESTREL_ROW,
    reading: () => false,
    tasks: () => tasks,
  });

  const drawer = new MediaQuery(DRAWER_QUERY, false);
  const desk = new MediaQuery("(width >= 1024px)", true);

  const views = [
    {
      value: "home",
      label: knowledgeWorkWords.homeTab,
      count: 0,
      draft: false,
    },
    { value: "board", label: "Board", count: 0, draft: false },
    { value: "table", label: "Table", count: 0, draft: false },
    { value: "routines", label: "Routines", count: 0, draft: false },
    { value: "decisions", label: "Decisions", count: 1, draft: false },
  ];
  const hrefOf = (query: string) => `/project/${KESTREL_ID}?${query}`;
</script>

{#snippet home()}
  <!-- The pane (ProjectPage `viewPane`): the view in the page's inset,
       scrolling on its own from 640px. -->
  <div
    class={[
      "flex min-h-0 max-w-full flex-auto flex-col overflow-y-auto pb-space-6 max-phone:shrink-0 max-phone:overflow-visible",
      PANE_INSET,
    ]}
    data-slot="pane"
  >
    <KnowledgeHome
      answering={sending}
      fileHref={(path) => folderFileHref(KESTREL_ID, path)}
      {now}
      srcOf={(path) => folderRawFile(KESTREL_ID, path).href}
      onanswer={(ask) => {
        const id = ask.request.requestId;
        sending = new Set([...sending, id]);
        setTimeout(() => {
          answered = { ...answered, [id]: Date.now() };
          sending = new Set([...sending].filter((one) => one !== id));
        }, 900);
      }}
      onanswerthere={() => undefined}
      onopenfile={openFileAt}
      onopenpage={() => undefined}
      onopentask={(id) => {
        pressed = { path: null, task: id };
      }}
      onrunagain={() => undefined}
      open={openFile}
      {openTask}
      pageHref={(name) => hrefOf(`view=decisions&page=${name}`)}
      taskHref={(id) => hrefOf(`task=${id}`)}
      {workstreams}
    />
  </div>
{/snippet}

{#snippet side()}
  {#if openFile}
    {#key openFile}
      <FolderFile
        onclose={closeSide}
        path={openFile}
        projectId={KESTREL_ID}
        {reviewShown}
      />
    {/key}
  {:else if openTask}
    <TaskPane
      allowedFrom={() =>
        new Set(KESTREL_STAGES_VIEW.stages.map((one) => one.name))}
      onchanged={() => undefined}
      onclose={closeSide}
      onmove={(id) => {
        const moved = tasks.find((one) => one.id === id);
        return moved
          ? Promise.resolve(kestrelTaskView(moved))
          : Promise.reject(new Error(`${id} isn’t a task of ${KESTREL_NAME}.`));
      }}
      onopen={(id) => {
        pressed = { path: null, task: id };
      }}
      projectId={KESTREL_ID}
      stages={KESTREL_STAGES_VIEW}
      taskId={openTask}
      {tasks}
    />
  {/if}
{/snippet}

<!-- The page: its head, its views and Home. In the split on a desk it is
     the split's page, a column of its own; on a phone it stands in the
     page's one scroller. -->
{#snippet page()}
  <div
    class={drawer.current
      ? "contents"
      : "flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"}
    data-slot="page-column"
  >
    <ProjectHead
      {lead}
      machine={null}
      onask={() => undefined}
      onfilter={() => undefined}
      onnewtask={() => undefined}
      onsettings={() => undefined}
      project={KESTREL_ROW}
      seated
      setup={null}
    />
    <div
      class="flex w-full min-w-0 ps-space-6 pe-space-6 pb-space-4 max-desk:ps-space-4 max-desk:pe-space-4 max-phone:hidden"
    >
      <ViewTabs
        current="home"
        hrefOf={(view) => hrefOf(`view=${view}`)}
        onchoose={() => undefined}
        {views}
      />
    </div>
    {@render home()}
  </div>
{/snippet}

<!-- The frame is the window: the shell fills it, as it fills the page. -->
<div class="flex h-dvh w-dvw min-w-0">
  <Shell>
    <div class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {#if drawer.current && openFile}
        <!-- Under 900px the file is a page of its own, with Back to Home. -->
        <div
          class="flex h-full min-h-0 flex-1 flex-col overflow-hidden max-phone:overflow-y-auto"
          data-project-page
          data-safe-bottom
          data-slot="project-page"
        >
          <FolderFile
            onclose={closeSide}
            page={{ backTo: KESTREL_NAME }}
            path={openFile}
            projectId={KESTREL_ID}
            {reviewShown}
          />
        </div>
      {:else}
        <!-- The page, as ProjectPage draws it: on a phone the one scroller,
             its foot clear of the views bar (--bar-reach). -->
        <div
          class="flex h-full min-h-0 flex-1 flex-col overflow-hidden max-phone:@container-size max-phone:overflow-x-hidden max-phone:overflow-y-auto max-phone:overscroll-y-contain max-phone:pb-(--bar-reach)"
          data-project-page
          data-safe-bottom
          data-slot="project-page"
          style:--bar-reach={"calc(var(--composer-panel) + var(--spacing-space-4) + var(--safe-bottom) + var(--spacing-space-3))"}
        >
          {#if drawer.current}
            {@render page()}
          {:else}
            <Split
              backLabel="Back to {knowledgeWorkWords.homeTab.toLowerCase()}"
              keys={{
                width: `cawco.task.width.${KESTREL_ID}`,
                expanded: `cawco.task.expanded.${KESTREL_ID}`,
              }}
              main={page}
              mainCap={desk.current ? 404 : undefined}
              open={openFile !== null || openTask !== null}
              {side}
            />
          {/if}
        </div>
        <ViewBar
          current="home"
          needs={workstreams.needs.length}
          needsOn={false}
          onchoose={() => undefined}
          onfiles={() => railFiles.ask(KESTREL_ID)}
          onnewsession={() => undefined}
          ontoggleneeds={() => undefined}
          {views}
        />
      {/if}
    </div>
  </Shell>
</div>
