<script lang="ts">
  /**
   * The New Session form, the one every start with no form of its own
   * opens: its prompt, the chips that say where it runs, the model and its
   * run, and Start. Its frame is a popover hanging from the trigger pressed
   * (NewSessionPopover), the bottom sheet under 640px (NewSessionDialog),
   * which keys it by its opening: each opening is a new draft
   * (new-session-draft.svelte.ts), read by the form's parts through context.
   *
   * A start belongs to its work, not to this form (DESIGN.md, The Work
   * Outlives Its Surface Rule): Start parks it (start-session.svelte.ts) and
   * the form shows it from there while open; closed, the start goes on as
   * its own row. Only Cancel drops what the form holds. Its picks are kept
   * in the tab's storage as they change and its prompt in the draft store,
   * so a reload opens it again as it was.
   */
  import { detach } from "@cawco/core/detach";
  import { configurePage } from "@cawco/core/words/configure";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { type Component, tick, untrack } from "svelte";
  import { on } from "svelte/events";
  import { z } from "zod";
  import { SessionDraftSchema } from "#lib/cawco/stored-shapes.js";
  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { sheetHeadVariants } from "#lib/components/ui/drawer/sheet-head.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import {
    IconToolFiles as Files,
    IconFire as Fire,
    IconFolderOpen as FolderOpen,
    IconChevronLeft,
    IconKey,
    IconShield,
    IconServerSquare as Server,
    IconStars as Stars,
    IconTerminal as Terminal,
    IconClose as X,
  } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { newId } from "#lib/platform/id.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { handOver } from "#lib/platform/motion/share.svelte.js";
  import {
    readJson,
    store,
    stored,
    unstore,
    writeJson,
  } from "#lib/platform/storage.js";
  import { goto } from "$app/navigation";
  import Choice from "../config/Choice.svelte";
  import {
    type ContinueSource,
    cancelContinuation,
    continuationStageWords,
    type SessionDraft,
  } from "../continue.svelte";
  import { conversationHref } from "../links";
  import { markColour, markHue } from "../mark";
  import { boardStore } from "../stores/board.svelte";
  import { projectAtFolder } from "../stores/projects.svelte";
  import AttachButton from "../transcript/AttachButton.svelte";
  import AttachmentChips from "../transcript/AttachmentChips.svelte";
  import { keepDraft } from "../transcript/keep-draft.svelte";
  import { speakerName } from "../transcript/speaker";
  import ContextChip from "./ContextChip.svelte";
  import ContinueSection from "./ContinueSection.svelte";
  import LifetimeChip from "./LifetimeChip.svelte";
  import LocationChip from "./LocationChip.svelte";
  import MachinesChip from "./MachinesChip.svelte";
  import ModelSection from "./ModelSection.svelte";
  import MoveStep from "./MoveStep.svelte";
  import NsPopoverGroup from "./NsPopoverGroup.svelte";
  import { placeOf, type SpawnPrefill, spawning } from "./new-session.svelte";
  import {
    type Chip,
    NewSessionDraft,
    setDraft,
    tilde,
  } from "./new-session-draft.svelte";
  import type { MenuItem } from "./ns-types";
  import ProjectChip from "./ProjectChip.svelte";
  import PromptEditor from "./PromptEditor.svelte";
  import {
    dropStart,
    keepDraftOf,
    parkedStart,
    parkKey,
  } from "./parked.svelte";
  import SessionFooter from "./SessionFooter.svelte";
  import { startSession } from "./start-session.svelte";

  let {
    open,
    prefill,
    continueFrom,
    onclose,
    onexitcontinue,
    sheet = false,
  }: {
    open: boolean;
    /** In the kit's bottom sheet: its head is the kit's, titled `title()`, so the form draws none. */
    sheet?: boolean;
    prefill?: SpawnPrefill;
    /** Continue in new session: the form starts a session from this one. The source says where. */
    continueFrom?: ContinueSource;
    onclose: () => void;
    /** The person deleted the source chip: the form stays open as a plain New Session. */
    onexitcontinue?: () => void;
  } = $props();

  /** Where the tab keeps the picks the form was left on, with what it was opened with. */
  const FORM_KEY = "cawco:new-session-form";
  const KeptSchema = z.object({
    opening: z.string(),
    picks: SessionDraftSchema,
    step: z.boolean(),
  });
  /** What the form was opened with, as its kept picks name it: read back only for the same. */
  /** What it was opened with: the frame makes a new form for each opening. */
  const opened = untrack(() => ({ prefill, continueFrom }));
  const opening = JSON.stringify({
    prefill: placeOf(opened.prefill) ?? null,
    continueFrom: opened.continueFrom ?? null,
  });
  /**
   * A parked start opens on what it was started with (a failed start's
   * Reopen); a form left as it was, on what it was left on.
   */
  const reopened = parkedStart(spawning.shown);
  const kept = readJson(FORM_KEY, KeptSchema.nullable(), null, "session");
  let restored: { picks: SessionDraft; step: boolean } | null = null;
  if (reopened) {
    restored = { picks: reopened.draft, step: false };
  } else if (kept?.opening === opening) {
    restored = kept;
  }
  const draft = setDraft(new NewSessionDraft(opened, restored));
  const message = draft.prompt;

  /**
   * This tab's key for the first prompt in the draft store: minted once and
   * kept in the tab's own storage, so a reload finds the same draft. A form
   * showing a parked start keeps that start's prompt under its own key.
   */
  const KEPT_KEY = "cawco:new-session-draft";
  function keptKey(): string {
    let id = stored("session", KEPT_KEY);
    if (!id) {
      id = newId();
      store("session", KEPT_KEY, id);
    }
    return `new-session:${id}`;
  }
  const keptDraft = keepDraft(message, () => {
    if (!open) {
      return null;
    }
    return spawning.shown && parkedStart(spawning.shown)
      ? parkKey(spawning.shown)
      : keptKey();
  });
  // The picks, kept as they change: under the tab's own key while the form
  // is on no start, on the failed start it shows (its Reopen opens on them).
  $effect(() => {
    if (!open) {
      return;
    }
    const { picks } = draft;
    if (spawning.shown) {
      keepDraftOf(spawning.shown, { ...picks, prompt: message.text });
    } else {
      writeJson(FORM_KEY, { opening, picks, step: draft.stepAsked }, "session");
    }
  });

  /** The parked start the form shows: its stage while it runs, its failure, the session it started. */
  const showing = $derived(open ? parkedStart(spawning.shown) : undefined);
  const busy = $derived(showing?.state === "running");
  /** What the form says went wrong: the hub's word on it, or the start's failure. */
  const failure = $derived(
    draft.error || (showing?.state === "failed" ? showing.error : "")
  );
  const lineHold = $derived(draft.holds.find((one) => one.at === "line"));
  const reading = $derived(
    failure ||
      lineHold?.words ||
      draft.note ||
      (draft.folderReading ? spawnWords.form.reading : "")
  );
  /** The line says only what is so, no hold: grey. */
  const informational = $derived(!(failure || lineHold));
  const notice = $derived(draft.holds.find((one) => one.at === "notice"));
  /** What puts the notice right, as its Configure page is marked: the CLI's glyph, the key for a sign-in; the shield for a mode. */
  const noticeIcon = $derived.by(() => {
    if (notice?.words !== draft.placementRefusal) {
      return IconShield;
    }
    return draft.placementFix?.slug === "cli-tools" ? Terminal : IconKey;
  });
  const footHold = $derived(draft.holds.find((one) => one.at === "foot"));
  const readingMorph = morph({ on: ["data-why", "data-two"] });

  // The start the form shows has started: the form leaves for its session.
  $effect(() => {
    if (showing?.state === "started" && showing.target) {
      detach(exitTo(showing.id, showing.target), "exitTo");
    }
  });

  let editor = $state<PromptEditor>();
  /**
   * A location set with Enter or "Use this folder": as its layer closes the
   * prompt takes the keys again; one closed any other way gives them back
   * to its chip.
   */
  let promptNext = false;
  /** The prompt takes the keys (the frame, as it opens). */
  export function focusPrompt(options?: { typed?: string }): void {
    editor?.focus(options);
  }
  /** Esc in step 2 goes back to the form; anywhere else it closes (the frame's dismissal). */
  export function escapeStep(event: KeyboardEvent): void {
    if (draft.step) {
      event.preventDefault();
      back();
    }
  }
  /** The form's name as its head says it, for the sheet's head. */
  export function title(): string {
    return draft.title;
  }

  /**
   * Start: the start is parked and runs there. Held, it goes nowhere, and a
   * location that holds it opens its chip on the field. Move & start goes
   * to step 2 first, whose Move it starts the move.
   */
  function start(): void {
    if (busy) {
      return;
    }
    draft.pressed = true;
    const [held] = draft.holds;
    if (held) {
      if (held.at === "foot" && held.words === draft.pathHold) {
        draft.popover = "location";
      }
      return;
    }
    if (draft.moving && !draft.step) {
      draft.stepAsked = true;
      draft.popover = null;
      return;
    }
    const id = startSession(draft, spawning.shown);
    // The prompt and picks went with the start: the next form is a new one.
    keptDraft.discard();
    unstore("session", FORM_KEY);
    spawning.shown = id;
    draft.popover = null;
  }
  function back(): void {
    draft.stepAsked = false;
    draft.error = "";
    // Back goes with the step it led out of: the keys go to the prompt.
    focusPrompt();
  }
  /** Cancel: what the form holds goes, its prompt, its picks, and the failed start it shows. */
  function cancel(): void {
    message.text = "";
    message.dropAttachments();
    keptDraft.discard();
    unstore("session", FORM_KEY);
    if (spawning.shown) {
      dropStart(spawning.shown);
    }
    onclose();
  }
  /** Cancel while a continuation runs: the hub stops it, and the form closes. */
  async function cancelContinue(): Promise<void> {
    if (!showing?.job) {
      return;
    }
    try {
      await cancelContinuation(showing.job);
      cancel();
    } catch (cause) {
      draft.error = failureWords(cause);
    }
  }
  /**
   * Leave for the started session as the form starts to close: the new
   * tab rises from where Start was pressed (motion/share) while the form's
   * exit plays over the page arriving.
   */
  async function exitTo(id: string, target: string): Promise<void> {
    handOver("session:new", `session:${target}`);
    message.text = "";
    message.dropAttachments();
    keptDraft.discard();
    dropStart(id);
    onclose();
    await tick();
    await goto(conversationHref(target, boardStore.instanceIndex));
  }

  /** A chip's popover, open or not, on the form's one surface. */
  const pop = (chip: Chip) => ({
    open: draft.popover === chip,
    onchange: (value: boolean) => {
      draft.popover = value ? chip : null;
    },
  });
  /** The `@` menu adds a machine or picks a project; the `/` menu lists what the session opens with. */
  function menuItems(type: "@" | "/", query: string): MenuItem[] {
    const hit = (text: string) =>
      !query || text.toLowerCase().includes(query.toLowerCase());
    if (type === "/") {
      return draft.commands
        .filter((command) => hit(command.name))
        .map((command) => ({
          key: `command:${command.name}`,
          label: `/${command.name}`,
          // Its family as the composer files it: a skill, else the plugin
          // or MCP server it came from, else a command.
          kind:
            command.type === "skill"
              ? spawnWords.form.kinds.skill
              : (command.source ?? spawnWords.form.kinds.command),
          icon: command.type === "skill" ? Stars : Terminal,
          hue: markColour(markHue(command.name)),
          serial: `/${command.name}`,
          apply: () => undefined,
        }));
    }
    return [
      ...draft.machineItems
        .filter((row) => row.online && hit(row.name))
        .map((row) => ({
          key: `machine:${row.id}`,
          label: row.name,
          kind: spawnWords.form.kinds.machine,
          icon: row.icon,
          hue: row.hue,
          serial: `@${row.name}`,
          apply: () => draft.addMachine(row.id),
        })),
      ...draft.projectItems
        .filter((row) => hit(row.name))
        .map((row) => ({
          key: `project:${row.id}:${row.machineId}`,
          label: row.name,
          kind: spawnWords.form.kinds.project,
          icon: Files,
          hue: row.hue,
          serial: `@${row.name}`,
          apply: () => draft.pickProject(row),
        })),
    ];
  }
  async function createProject(named: { name: string; path: string }) {
    const created = await projectAtFolder({
      machineId: draft.machineIds[0] ?? "",
      cwd: named.path,
      name: named.name,
    });
    // The folder asked about may have joined a project whose primary place
    // is on another machine.
    draft.pickProject({
      id: created.id,
      machineId: created.place.machineId,
      path: created.place.path,
    });
  }

  /** Cmd/Ctrl+Enter starts from anywhere in the form. */
  const startKeys = (node: HTMLElement) =>
    on(node, "keydown", (event) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key === "Enter" &&
        !(event.defaultPrevented || event.isComposing)
      ) {
        event.preventDefault();
        start();
      }
    });
  /** A scroll this soon (ms) after the person's wheel or finger is theirs. */
  const BY_HAND_MS = 200;
  let movedByHand = Number.NEGATIVE_INFINITY;
  /**
   * Only a scroll the person makes shuts the open chip's layer: a scroll
   * the layout makes (the phone turning, the keyboard rising) leaves it.
   */
  function bodyMoved(event: Event & { currentTarget: HTMLElement }) {
    // A chip's layer is the open one; the frame's own (the desk's popover)
    // holds the body, and a wheel in it is the person's.
    const layer =
      event.target instanceof Element
        ? event.target.closest("[data-kit-layer]")
        : null;
    if (!layer || layer.contains(event.currentTarget)) {
      movedByHand = performance.now();
    }
  }
  function bodyScroll() {
    if (draft.popover && performance.now() - movedByHand < BY_HAND_MS) {
      draft.popover = null;
    }
  }
  const sheetHead = sheetHeadVariants();
  const machine = $derived(draft.machine);
  const pair = $derived(Boolean(continueFrom) && draft.carry === "summary");
</script>

<!-- Its head, body, notices and footer are the frame's children; in the
     sheet the head is the kit's, and step 2's Back is the form's first row.
     While a start runs the form takes no input; the footer stays live so
     the pending Start keeps its focus. -->
<div class="contents" {@attach startKeys}>
  {#if sheet}
    {#if draft.step}
      <div
        data-slot="back"
        class="flex flex-none pt-sheet-room pb-space-2"
        inert={busy}
      >
        <Button data-vaul-no-drag onclick={back} size="sm" variant="ghost">
          <IconChevronLeft />
          <span>{spawnWords.form.back}</span>
        </Button>
      </div>
    {/if}
  {:else}
    <div
      data-slot="head"
      class={sheetHead.head({
        class: "gap-space-3 px-space-1 pt-space-1 pb-space-2",
      })}
      inert={busy}
    >
      <div class="flex min-w-0 items-center gap-space-3">
        {#if draft.step}
          <!-- Step 2's way back leads the head; Close stands at its end. -->
          <BarGlass form="group">
            <BarItem
              data-vaul-no-drag
              icon={IconChevronLeft}
              keys="Esc"
              label={spawnWords.form.back}
              onclick={back}
            />
          </BarGlass>
        {:else}
          <!-- A single view: Close leads the head (the owner's title-bars-close pick). -->
          {@render closeGlass()}
        {/if}
        <!-- Step 2's title is the move's question: it wraps whole, so its
             destination is never what an ellipsis takes. -->
        <h2
          data-slot="title"
          class="type-title m-0 min-w-0 text-tx not-data-wraps:truncate data-wraps:text-balance"
          data-wraps={draft.step || undefined}
        >
          <MorphText text={draft.title} wrap={draft.step} />
        </h2>
      </div>
      {#if draft.step}
        {@render closeGlass()}
      {/if}
    </div>
  {/if}
  <!-- A capped body fades the edge it has more to scroll to; in the sheet
       its scroll padding is the room it rests clear of the kit's head by. -->
  <div
    data-slot="body"
    class={[
      "fai-scroll kit-edge-fade-block group min-h-0 flex-initial overflow-auto",
      sheet
        ? "-mx-space-1 touch-pan-y overscroll-contain rounded-none bg-transparent px-space-1 pb-space-4"
        : "rounded-lg px-space-4 pt-space-4 pb-space-6",
      sheet && !draft.step
        ? "pt-ns-body-top scroll-pt-ns-body-top head-fade-scroller"
        : sheet && "pt-space-3",
    ]}
    data-stepped={draft.step || undefined}
    data-vaul-no-drag
    inert={busy}
    onscroll={bodyScroll}
    ontouchmove={bodyMoved}
    onwheel={bodyMoved}
  >
    <!-- One popover surface for every chip in the form. -->
    <NsPopoverGroup {open}>
      <!-- One track as wide as the body: a chip's long folder ends in its
           ellipsis rather than widening the sheet. -->
      <section
        data-slot="prompt-sec"
        class="relative z-1 grid grid-cols-1 gap-space-2 motion-safe:animate-ns-sec"
      >
        <div class="group-data-stepped:hidden">
          <SectionHeader
            hue="var(--color-label-cyan)"
            label={continueFrom ? spawnWords.nextStep : spawnWords.prompt}
          />
        </div>
        <InputGroup.Root data-slot="composer" look="frame-lg">
          <div class="relative grid grid-cols-1 rounded-inherit">
            <div class="contents group-data-stepped:hidden">
              <PromptEditor
                lead={continueFrom && {
                  key: "continue-source",
                  harness: continueFrom.harness,
                  label: continueFrom.title,
                  title: continueFrom.title,
                }}
                {menuItems}
                onleadremove={onexitcontinue}
                onpaste={(data) => message.paste(data)}
                onsubmit={start}
                bind:this={editor}
                bind:value={message.text}
              />
              <AttachmentChips draft={message} />
            </div>
            <div
              data-slot="chips"
              class="flex flex-wrap items-center gap-space-2 px-space-3 pt-space-2 pb-space-3 hit-gap-x-space-2 hit-gap-y-space-2 coarse:gap-y-space-4 coarse:hit-gap-y-space-4"
              inert={draft.step}
            >
              {#if draft.fork}
                <!-- A fork runs where its conversation is: its machine, folder
                     and lifetime are its source's, said, not offered. -->
                {@render fixed(
                  Server,
                  draft.machineName,
                  draft.machineName,
                  "text-label-cyan"
                )}
                {@render fixed(FolderOpen, tilde(draft.fork.cwd))}
                {@render fixed(Fire, spawnWords.lifetime.ephemeral)}
              {:else}
                <MachinesChip
                  {...pop("machines")}
                  machines={draft.machineItems}
                  ontoggle={(id) => draft.toggleMachine(id)}
                  pressed={draft.pressed}
                  selected={draft.machineIds}
                />
                {#if draft.sourceProject}
                  {@render fixed(
                    Files,
                    spawnWords.form.startsIn(draft.sourceProject.name),
                    spawnWords.form.startsInWhy(draft.sourceProject.name)
                  )}
                {:else}
                  <ProjectChip
                    {...pop("project")}
                    home={machine?.home}
                    onclear={() => draft.clearProject()}
                    oncreate={createProject}
                    onpick={(row) => draft.pickProject(row)}
                    projectId={draft.projectId}
                    projects={draft.projectItems}
                  />
                {/if}
                <LocationChip
                  {...pop("location")}
                  asked={draft.pressed && draft.pathHold !== ""}
                  dir={draft.moveTo ? draft.moveDestination : draft.cwd}
                  {informational}
                  locked={draft.moveTo ? !draft.moveUnlocked : draft.locked}
                  machineId={draft.machineIds[0] ?? ""}
                  machineName={machine?.hostname ?? ""}
                  mode={draft.repo === undefined ? "dir" : "repo"}
                  oncommit={() => {
                    promptNext = true;
                    draft.popover = null;
                  }}
                  onclosefocus={() => {
                    if (!promptNext) {
                      return false;
                    }
                    promptNext = false;
                    focusPrompt();
                    return true;
                  }}
                  ondir={(value) => draft.setFolder(value)}
                  onmode={(value) => draft.setSource(value)}
                  onoverride={() => draft.unlock()}
                  onrepo={(value) => {
                    draft.repo = value;
                  }}
                  {reading}
                  repo={draft.repo ?? ""}
                />
                <LifetimeChip
                  {...pop("lifetime")}
                  ephemeral={draft.spinOff}
                  onlifetime={(value) => {
                    draft.spinOff = value;
                  }}
                />
              {/if}
              <!-- A fork or a continuation carries its conversation: it starts
                   with that context whatever this says, so it is not offered. -->
              {#if !(draft.fork || continueFrom)}
                <ContextChip
                  {...pop("context")}
                  clean={draft.clean}
                  onclean={(value) => {
                    draft.clean = value;
                  }}
                />
              {/if}
              <!-- Attach acts on the prompt: it stands apart, at the row's end. -->
              <span class="ms-auto inline-flex"
                ><AttachButton draft={message} /></span
              >
            </div>
          </div>
        </InputGroup.Root>
        <!-- One line that never changes the card's height; a move's takes two. -->
        <p
          data-slot="reading"
          data-why={Boolean(failure || lineHold) || undefined}
          aria-live="polite"
          class="type-meta m-0 truncate text-danger group-data-stepped:not-data-why:hidden data-informational:text-tx-2 data-two:line-clamp-2 data-two:text-pretty data-two:whitespace-normal"
          data-informational={informational || undefined}
          data-two={draft.moveTo !== null || undefined}
          title={reading}
          {@attach readingMorph}
        >
          {#if reading === spawnWords.form.reading}
            <span class="mark-line inline-flex items-center gap-space-2"
              ><LiveDot /><span>{reading}</span></span
            >
          {:else}
            {reading || " "}
          {/if}
        </p>
        <MoveStep />
      </section>
      <!-- The prompt and the settings, parted by the hairline. -->
      <hr
        class="mt-space-4 mb-0 mx-0 h-px border-0 bg-ui group-data-stepped:hidden"
      />
      <div
        data-slot="stack"
        class="mt-space-4 grid gap-space-4 group-data-stepped:hidden"
      >
        {#if draft.moveFromChoice.length > 0 && draft.moveFrom}
          <div in:unfold|global out:unfold>
            <Choice
              label={spawnWords.form.moveFrom}
              onchange={(next) => {
                draft.moveFromPick = next;
              }}
              options={draft.moveFromChoice.map((place) => ({
                value: place.id,
                label: spawnWords.form.moveFromFolder(
                  tilde(place.path),
                  boardStore.machines.find(
                    (row) => row.machineId === place.machineId
                  )?.hostname ?? place.machineId
                ),
              }))}
              value={draft.moveFrom.id}
            />
          </div>
        {/if}
        <ContinueSection onleave={onclose}>
          <div
            class="grid gap-space-2 motion-safe:animate-ns-sec"
            style:--delay={staggered(pair ? 2 : 1)}
          >
            <ModelSection
              account={draft.accountTool}
              harness={draft.harness}
              installed={draft.installed}
              label={continueFrom
                ? spawnWords.form.continueOn
                : spawnWords.form.model}
              machineIds={draft.machineIds}
              machineName={draft.machineName}
              model={draft.model}
              onharness={(value) => draft.chooseHarness(value)}
              onleave={draft.fork ? undefined : onclose}
              onmodel={(id) => draft.chooseModel(id)}
              refusal={draft.harnessRefusal}
              tools={{
                efforts: draft.efforts,
                effort: draft.effortShown,
                effortOff: draft.effortOff,
                oneffort: (level) => draft.chooseEffort(level),
                harness: draft.harness,
                modes: draft.modes,
                permission: draft.mode,
                onpermission: (value) => draft.chooseMode(value),
              }}
              unavailable={(entry) =>
                (continueFrom ? draft.targetRefusal(entry) : undefined) ??
                draft.offAccount(entry)}
              unsigned={draft.offer.unsigned}
            />
          </div>
        </ContinueSection>
      </div>
    </NsPopoverGroup>
  </div>
  {#if notice}
    <!-- Beside Start: why the hub won't take it here, and the page that
         puts it right; followed, the form closes as × closes it. -->
    <div
      class="flex-none pt-space-2"
      data-slot="start-notice"
      data-vaul-no-drag
      in:unfold|global
      out:unfold
    >
      <Alert icon={noticeIcon} role="status" variant="warning">
        <AlertTitle>{notice.words}</AlertTitle>
        {#if notice.words === draft.placementRefusal && draft.placementFix}
          <AlertDescription>
            <a
              class="rounded-xs text-accent no-underline hover:text-accent"
              href={draft.placementFix.href}
              onclick={onclose}>Open {configurePage(draft.placementFix.slug)}</a
            >
          </AlertDescription>
        {/if}
      </Alert>
    </div>
  {:else if draft.autoElsewhere}
    {@render shield(spawnWords.autoElsewhere(speakerName(draft.harness)))}
  {/if}
  <!-- Full Send, however it got there, stands beside Start. -->
  {#if draft.fullSendWarning}
    {@render shield(
      draft.fullSendCarried
        ? spawnWords.fullSendCarried
        : spawnWords.fullSendOn,
      draft.fullSendWarning
    )}
  {/if}
  <div class="contents" data-vaul-no-drag>
    <SessionFooter
      {busy}
      busyLabel={showing?.stage || continuationStageWords.starting}
      cancellable={busy && Boolean(showing?.job)}
      disabled={draft.holds.length > 0}
      failed={failure !== ""}
      held={busy || footHold?.words === failure ? "" : (footHold?.words ?? "")}
      oncancel={busy && showing?.job ? cancelContinue : cancel}
      onstart={start}
      startLabel={draft.startLabel}
    />
  </div>
</div>

{#snippet closeGlass()}
  <BarGlass form="group">
    <BarItem
      data-vaul-no-drag
      icon={X}
      keys={draft.step ? undefined : "Esc"}
      label={spawnWords.form.close}
      onclick={onclose}
    />
  </BarGlass>
{/snippet}
{#snippet fixed(
  icon: Component<{ class?: string }>,
  label: string,
  title = label,
  ink = "text-label-orange"
)}
  {@const Icon = icon}
  <span
    data-variant="static"
    class={chipVariants({ variant: "setting", class: "min-w-0" })}
    {title}
  >
    <Icon class={ink} />
    <span data-slot="chip-label">{label}</span>
  </span>
{/snippet}
{#snippet shield(title: string, line?: string)}
  <div
    class="flex-none pt-space-2"
    data-slot="start-notice"
    data-vaul-no-drag
    in:unfold|global
    out:unfold
  >
    <Alert role="status" variant="warning" icon={IconShield}>
      <AlertTitle>{title}</AlertTitle>
      {#if line}
        <AlertDescription>{line}</AlertDescription>
      {/if}
    </Alert>
  </div>
{/snippet}
