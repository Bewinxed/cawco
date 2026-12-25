<script lang="ts">
  import { isFleetProject } from "@cawco/core/fleet-project";
  import { machineLabel } from "@cawco/core/machine-names";
  /**
   * The project's head: one row, as tall as Caw's 48px seat, every control
   * centred on it, wherever the name keeps its room beside Caw and More.
   *
   * Leading, the name, renamed where it stands, on one line that ends in an
   * ellipsis; then the place, a bare BarItem as the top bar's glass holds
   * (bar-glass's surface brief, "The top bar's glass, Caw's head and its
   * cards"): the primary checkout's machine as its OS mark, or the folder
   * while the project's one place is its folder on the hub, named in its
   * tooltip (DESIGN.md, "A place shown as a place. … a path is never
   * printed in a bar"). A press opens the project page's Settings view
   * (settings/, `onsettings`). Caw's words are not in the head:
   * his seat's face, his panel and Needs you carry them.
   *
   * Trailing, Caw at 48px with his switch beside him (CawSeatSwitch: awake
   * or asleep, a press on him still opening his conversation), at the
   * head's end so the name's start edge stays where it is when he stands
   * over the empty board instead; then one glass
   * capsule (the kit's BarGlass, `form="group"`) of bare symbols, each named
   * in its tooltip: Ask Caw (his panel on a new conversation, the caret in his
   * composer: work in a project starts by telling Caw, PRD §5.6), Spin off,
   * and More holding its setup (Finish setting it up while it is not set
   * up, Change how it runs once it is: the project-setup skill's one page,
   * through Caw), Project settings (the Settings view), Caw's settings (CawSettings, off More: a popover on a desk, the
   * bottom sheet on a phone, CawSettingsLayer), Spend, then Forget and Delete
   * (and, first, what the bar has no room for; on a phone New task, Filter
   * tasks… and Ask Caw for a view as well), each with its glyph. Nothing in the head is on the coral: no view
   * of a project is for asking Caw (One prominent action, trailing).
   *
   * The head lays itself out by its own width (`@container/head`), so a
   * narrow pane of a desk's split folds as a phone does. Under 640px the row
   * is the name's: the capsule holds More alone, and Caw's seat stands
   * without his switch, his face saying awake or asleep. The switch heads
   * Caw's settings, in More; Ask Caw, Spin off and Full size are in More
   * (Apple HIG, Toolbars: "Prioritize only the most important items for
   * inclusion in the main toolbar area … Create a More menu to include
   * additional items"), but on a phone Ask Caw is the "+" of the page's
   * views bar (ViewBar), which opens Caw's panel as this one does. Under
   * 320px the place goes too (Project settings, in More). Under 240px,
   * where the name would keep less than 120px beside Caw and More, it
   * stands under them on two lines at most, as a large title does (decision
   * page `project-head-narrow`).
   *
   * With the board empty and events on, Caw stands over the empty board
   * instead (picks.md), and his slot here closes.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { projectWords } from "@cawco/core/words/project";
  import { projectEndWords } from "@cawco/core/words/project-ends";
  import { viewsWords } from "@cawco/core/words/views";
  import { flushSync, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import OsMark from "#lib/cawco/OsMark.svelte";
  import ProjectEndTray from "#lib/cawco/ProjectEndTray.svelte";
  import { askEnd } from "#lib/cawco/project-end.svelte.js";
  import type { ProjectRow } from "#lib/cawco/projects.js";
  import { checkoutOf } from "#lib/cawco/projects.js";
  import RenameField from "#lib/cawco/RenameField.svelte";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { newSession, spawning } from "#lib/cawco/spawn/new-session.svelte.js";
  import { cawOffAt, stopWork } from "#lib/cawco/stop-work.svelte.js";
  import type { Machine } from "#lib/cawco/stores/board.svelte.js";
  import { editProject } from "#lib/cawco/stores/projects.svelte.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { EditTrigger } from "#lib/components/ui/edit-trigger/index.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconArchive,
    IconChatAdd,
    IconColumns,
    IconDeleteForGood,
    IconFilter,
    IconFolder,
    IconFork,
    IconInfo,
    IconMaximize,
    IconMinimize,
    IconMore,
    IconPlus,
    IconSettings,
    IconSparkles,
    IconUsage,
  } from "#lib/icons.js";
  import { appear } from "#lib/platform/arrives.js";
  import { failureWords as message } from "#lib/platform/hub-read.js";
  import {
    dur,
    easeInOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { goto } from "$app/navigation";
  import CawSeatSwitch from "../caw-settings/CawSeatSwitch.svelte";
  import CawSettingsLayer from "../caw-settings/CawSettingsLayer.svelte";
  import ProjectCawSettings from "../caw-settings/ProjectCawSettings.svelte";
  import { fullSize } from "../workspace/full-size.svelte";
  import type { CawLead } from "./caw-lead.svelte";

  let {
    project,
    machine,
    lead,
    seated,
    onnewtask,
    onask,
    onfilter,
    onsettings,
    setup,
  }: {
    /** Open the project page's Settings view (ProjectPage's `settings` tab). */
    onsettings: () => void;
    /** Filter the tasks, from the menu on a phone, where the strip has no room for it. */
    onfilter: (anchor: HTMLElement) => void;
    project: ProjectRow;
    machine: Machine | null;
    lead: CawLead;
    /** Caw sits here; off while he stands over the empty board. */
    seated: boolean;
    /** Add a task by hand, from the menu; null while the project has no stage to add one into (not set up). */
    onnewtask: (() => void) | null;
    /** Ask Caw for a view, from the menu; null while Caw can't start. */
    onask: ((anchor: HTMLElement) => void) | null;
    /** Its setup, from the menu: finish it, or change how it runs; null while Caw can't start. */
    setup: { label: string; run: () => void } | null;
  } = $props();

  /** A phone: the views bar at the page's foot, no strip under the head. */
  const phone = new MediaQuery(PHONE_QUERY);
  let fullItem = $state<HTMLElement | null>(null);
  /** The head's width folded its symbols away, read as More opens: it lists them exactly while the bar draws none. */
  let folded = $state(false);
  /**
   * Caw's settings stand open: open again after a reload while his off
   * tray stands in them (stop-work.svelte.ts), so it comes back where it was.
   */
  let cawOpen = $state(
    untrack(() => {
      const off = stopWork.of("caw-off", project.id);
      return off?.open === true && off.at === cawOffAt(project.id);
    })
  );
  let more = $state<HTMLElement | null>(null);
  let moreOpen = $state(false);
  /** New task, pressed in the menu: shut first, since an open menu takes the focus back off the field the press puts it in. */
  const newTask = (opens: () => void) => {
    flushSync(() => {
      moreOpen = false;
    });
    opens();
  };
  /** The place an end asked from this head's More stands (project-end.svelte.ts). */
  const endAt = $derived(`head:${project.id}`);

  /** Its primary checkout; none while the person has given it no folder, and on the Fleet project. */
  const primary = $derived(checkoutOf(project));
  /** The place's tooltip: its machine's name, the hub's folder for Fleet, or that it has none. */
  const placeTip = $derived.by(() => {
    if (!primary) {
      return isFleetProject(project.id)
        ? projectWords.hubFolder
        : projectWords.noFolder;
    }
    return machine ? machineLabel(machine.hostname) : projectWords.details;
  });

  /**
   * His slot opens and closes over --duration-slow on --ease-in-out as he comes
   * and goes; the capsule beside it slides with its width.
   */
  function slot(node: HTMLElement) {
    if (!motionOk.current) {
      return appear(node);
    }
    const width = node.offsetWidth;
    return {
      duration: dur("--duration-slow"),
      easing: easeInOut,
      // CSS can't: it opens to its content's width, read off the page, its content held at that width.
      css: (t: number) => `inline-size:${t * width}px;opacity:${t}`,
    };
  }

  /**
   * The name is edited where it stands: a press on it turns it into a field
   * of the same type, size and place, holding the name. Enter, or leaving
   * it, sends it; the field stays, read-only, until the project is named by
   * it, and Escape puts the name back. A refusal leaves what was typed in
   * the field and the hub's words under it.
   */
  let draft = $state<string | null>(null);
  let renaming = $state<string | null>(null);
  let renameFault = $state<string | null>(null);

  function editName(): void {
    draft = project.name;
    renameFault = null;
  }

  function stopEditing(): void {
    draft = null;
    renaming = null;
    renameFault = null;
  }

  async function commitName(): Promise<void> {
    if (draft === null || renaming !== null) {
      return;
    }
    const next = draft.trim();
    if (next === project.name) {
      stopEditing();
      return;
    }
    renaming = next;
    renameFault = null;
    try {
      await editProject(project.id, { name: next });
    } catch (error) {
      renaming = null;
      renameFault = message(error);
    }
  }

  // Named: the field gives way to the name it sent.
  $effect.pre(() => {
    if (renaming !== null && project.name === renaming) {
      stopEditing();
    }
  });

  // Another project's page: its name is not this one's draft.
  let editedId: string | undefined;
  $effect.pre(() => {
    if (editedId !== undefined && project.id !== editedId) {
      stopEditing();
    }
    editedId = project.id;
  });

  /**
   * Spin off: the New Session form at `trigger` (its symbol, or More on a
   * phone, where the menu holds it), as a spin-off on the project's
   * checkout. Harness, model and mode are the form's own: the mode the
   * person last started in, and with none, Start says it waits for one.
   */
  function spinOff(trigger: HTMLElement | null) {
    if (!(primary && trigger)) {
      return;
    }
    newSession(
      {
        machineId: primary.machineId,
        cwd: primary.path,
        projectId: project.id,
        spinOff: true,
      },
      trigger
    );
  }
</script>

<header
  data-slot="project-head"
  class="@container/head flex-none p-inset max-desk:pb-items"
>
  <div
    data-slot="head-row"
    class="flex min-h-12 items-center gap-x-groups gap-y-items @max-head-row/head:flex-wrap"
  >
    <!-- Leading: the name, then the place. The pair is as wide as it holds
       and gives way first: the name ends in its ellipsis before anything
       trailing moves. While the name is a field the pair takes the row's
       room, so the field has it to type in. -->
    <div
      data-slot="who"
      class="flex min-w-0 shrink items-center gap-items has-data-field:grow @max-head-row/head:order-last @max-head-row/head:basis-full"
    >
      <!-- The name bleeds `inside` past the page's edge on each side (its tint
         and field): the title takes both bleeds into its own box, so the
         name fills it whole and nothing stands outside the title. Its ring
         sits inside the name's box, which the title clips to one line. -->
      <h1
        data-slot="title"
        class="-mx-inside min-w-0 shrink grow truncate type-title text-tx @max-head-row/head:whitespace-normal"
      >
        {#if draft !== null}
          <RenameField
            data-slot="name"
            label="Project name"
            look="heading"
            oncancel={stopEditing}
            onsend={commitName}
            refused={renameFault !== null}
            sending={renaming !== null}
            bind:value={draft}
          />
        {:else}
          <EditTrigger
            data-slot="name"
            look="heading"
            onclick={editName}
            title="Rename {project.name}"
          >
            <span
              class="@max-head-row/head:line-clamp-2 @max-head-row/head:wrap-anywhere"
              >{project.name}</span
            >
          </EditTrigger>
        {/if}
      </h1>
      <!-- The place, a bare BarItem outside the glass: its machine's mark in its linear face, or
         the hub's folder, named in its tooltip. It opens the project's
         Settings view. -->
      <BarItem
        data-place-line
        label={projectWords.details}
        layout="head-xs"
        onclick={onsettings}
        tip={placeTip}
      >
        {#if primary && machine}
          <OsMark data-slot="bar-symbol" aria-hidden="true" os={machine.os} />
        {:else}
          <IconFolder data-slot="bar-symbol" aria-hidden="true" />
        {/if}
      </BarItem>
    </div>
    <div data-slot="acts" class="ms-auto flex flex-none items-center gap-items">
      <!-- He sits at the head's end, by the capsule, so the name's start edge
         is the same whether he sits here or stands over the empty board.
         His seat holds its place while he is read; a read the hub refused
         draws no one, so no empty seat stands by the capsule. -->
      {#if seated && !(lead.refused !== null && lead.project === null)}
        <div data-slot="seat" class="flex-none" transition:slot>
          <CawSeatSwitch
            {lead}
            projectId={project.id}
            projectName={project.name}
          />
        </div>
      {/if}
      <!-- One capsule of the panel's glass, the top bar's trailing group its
         recipe: bare symbols, each named for a screen reader and in its
         tooltip. In a head under 640px it holds More alone. -->
      <BarGlass form="group">
        <!-- New work starts by telling Caw (PRD §5.6): his panel where the
           hub's one decision puts the words (his conversation while warm
           and under its token cap, else on from a summary, else a new one),
           the caret in his composer. -->
        <BarItem
          data-new-session
          icon={IconChatAdd}
          label={projectWords.askCaw}
          layout="head"
          onclick={() => lead.askCaw()}
        />
        {#if primary}
          <BarItem
            aria-haspopup="dialog"
            data-spin-off
            icon={IconFork}
            label={projectWords.spinOff}
            layout="head"
            onclick={(event) => spinOff(event.currentTarget)}
          />
        {/if}
        <!-- Full size: the tab fills the window, the rail and the tabs put
           away; pressed again, or Escape, they come back (full-size.svelte.ts). -->
        <BarItem
          aria-keyshortcuts={fullSize.on ? "Escape" : undefined}
          data-full-size
          icon={fullSize.on ? IconMinimize : IconMaximize}
          label={fullSize.on
            ? projectWords.exitFullSize
            : projectWords.fullSize}
          layout="head"
          onclick={() => fullSize.toggle()}
          pressed={fullSize.on}
          bind:ref={fullItem}
        />
        <DropdownMenu.Root
          bind:open={moreOpen}
          onOpenChange={(open) => {
            if (open) {
              folded = fullItem?.checkVisibility() === false;
            }
          }}
        >
          <DropdownMenu.Trigger>
            {#snippet child({ props })}
              <BarItem
                data-head-more
                icon={IconMore}
                label={commonWords.moreFor(project.name)}
                {props}
                bind:ref={more}
              />
            {/snippet}
          </DropdownMenu.Trigger>
          <!-- An end asked here keeps the focus its tray took, and the New
             Session form a Spin off opened keeps the focus it took: the menu
             doesn't hand it back to More as it closes. -->
          <DropdownMenu.Content
            align="end"
            aria-label={commonWords.moreFor(project.name)}
            width="regular"
            onCloseAutoFocus={(event) => {
              if (stopWork.asksAt(endAt) || spawning.open) {
                event.preventDefault();
              }
            }}
          >
            {#if folded}
              {#if !phone.current}
                <DropdownMenu.Item onSelect={() => lead.askCaw()}>
                  <IconChatAdd />
                  <span>{projectWords.askCaw}</span>
                </DropdownMenu.Item>
              {/if}
              {#if primary}
                <DropdownMenu.Item onSelect={() => spinOff(more)}>
                  <IconFork />
                  <span>{projectWords.spinOff}</span>
                </DropdownMenu.Item>
              {/if}
              <DropdownMenu.Item onSelect={() => fullSize.toggle()}>
                {#if fullSize.on}
                  <IconMinimize />
                  <span>{projectWords.exitFullSize}</span>
                {:else}
                  <IconMaximize />
                  <span>{projectWords.fullSize}</span>
                {/if}
              </DropdownMenu.Item>
            {/if}
            {#if phone.current}
              {#if onnewtask}
                <DropdownMenu.Item onSelect={() => newTask(onnewtask)}>
                  <IconPlus />
                  <span>New task</span>
                </DropdownMenu.Item>
              {/if}
              <DropdownMenu.Item
                onSelect={() => {
                  if (more) {
                    onfilter(more);
                  }
                }}
              >
                <IconFilter />
                <span>Filter tasks…</span>
              </DropdownMenu.Item>
              {#if onask}
                <DropdownMenu.Item
                  onSelect={() => {
                    if (more) {
                      onask?.(more);
                    }
                  }}
                >
                  <IconSparkles />
                  <span>{viewsWords.ask}</span>
                </DropdownMenu.Item>
              {/if}
            {/if}
            {#if folded || phone.current}
              <DropdownMenu.Separator />
            {/if}
            {#if setup}
              <DropdownMenu.Item onSelect={() => setup?.run()}>
                <IconColumns />
                <span>{setup.label}</span>
              </DropdownMenu.Item>
            {/if}
            <DropdownMenu.Item onSelect={onsettings}>
              <IconInfo />
              <span>{projectWords.details}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => {
                cawOpen = true;
              }}
            >
              <IconSettings />
              <span>{projectWords.cawSettings}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() =>
                goto(`/usage?project=${encodeURIComponent(project.id)}`)}
            >
              <IconUsage />
              <span>Spend</span>
            </DropdownMenu.Item>
            <!-- The project's two ends, set apart at the end: Forget, which
               can be undone, a plain row with the archive glyph; Delete,
               which cannot, the house's destructive item. -->
            <DropdownMenu.Separator />
            <!-- Each end unfolds under this head (project-end.svelte.ts). -->
            <DropdownMenu.Item
              onSelect={() => askEnd(project, endAt, "forget")}
            >
              <IconArchive />
              <span>{projectEndWords.forgetProject}</span>
            </DropdownMenu.Item>
            <DropdownMenu.Item
              onSelect={() => askEnd(project, endAt, "delete")}
              variant="destructive"
            >
              <IconDeleteForGood />
              <span>{projectEndWords.deleteProject}</span>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </BarGlass>
    </div>
  </div>
</header>
<!-- What the hub refused, under the head as a line of its own, in its
     words: a rename. -->
<div data-slot="head-faults" class="px-inset">
  <RowFault again={commitName} reason={renameFault} />
</div>
<!-- Caw's settings, off More: the project's own, beside its other settings. -->
<CawSettingsLayer anchor={more} projectName={project.name} bind:open={cawOpen}>
  {#snippet panel(sheet)}
    <ProjectCawSettings {lead} {machine} {project} {sheet} />
  {/snippet}
</CawSettingsLayer>
<!-- An end asked from More, under the head, from where its title starts. -->
<!-- The tray on the page's gutters: 25px in at the start (18 under the desk
     line, DESIGN.md, Layout) and 18 at the end, so it never meets the screen. A window too short for its
     words and actions scrolls it here: a desk's page is held
     (`overflow-hidden`), and no wheel reaches past it. -->
<div
  data-slot="project-end"
  class="tray-indent-inset fold-flat max-phone:contents phone:min-h-0 phone:overflow-y-auto"
  style:--ask-end="var(--inset)"
  style:--fault-end="var(--inset)"
>
  <ProjectEndTray
    at={endAt}
    opener={() => more}
    projectId={project.id}
    class="max-w-128"
  />
</div>
