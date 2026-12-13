<script lang="ts">
  /**
   * The New Session form: its prompt, the chips that say where it runs, the
   * model and its run, and Start. Its frame (NewSessionPopover, the sheet
   * under 640px) makes a new form for each opening. Start parks the start
   * (start-session.svelte.ts), which outlives the form; only Cancel drops
   * what the form holds. Its picks and prompt are kept in the tab as they
   * change, so a reload opens it again as it was.
   */
  import { detach } from "@cawco/core/detach";
  import { descriptorOf } from "@cawco/core/harness/kinds";
  import { configurePage } from "@cawco/core/words/configure";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { type Component, tick, untrack } from "svelte";
  import { on } from "svelte/events";
  import { z } from "zod";
  import { SessionDraftSchema } from "#lib/cawco/stored-shapes.js";
  import * as A from "#lib/components/ui/alert/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { sheetHeadVariants } from "#lib/components/ui/drawer/sheet-head.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { LayerClose } from "#lib/components/ui/layer-close/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import * as I from "#lib/icons.js";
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
  import type { ContinueSource } from "../continue.svelte";
  import {
    cancelContinuation,
    continuationStageWords,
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
  import { hostOf, tilde } from "./machine-rows";
  import NsPopoverGroup from "./NsPopoverGroup.svelte";
  import { placeOf, type SpawnPrefill, spawning } from "./new-session.svelte";
  import { type Chip, NewSessionDraft } from "./new-session-draft.svelte";
  import type { MenuItem } from "./ns-types";
  import OptionsChip from "./OptionsChip.svelte";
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
  import WhereChip from "./WhereChip.svelte";

  interface Notice {
    fix?: { slug: "accounts" | "cli-tools"; href: string };
    icon: Component;
    line?: string;
    title: string;
  }
  let {
    open,
    prefill,
    continueFrom,
    onclose,
    onexitcontinue,
    sheet = false,
    look = "split",
  }: {
    open: boolean;
    /**
     * How the composer's chips are laid out, while both are drawn for a
     * pick: `address`, where it runs as one chip (WhereChip) with lifetime
     * and context behind an icon control beside Attach, each shown as its
     * chip once changed; `split`, the machine, project and location chips,
     * with lifetime and context folded into one chip at the row's end.
     */
    look?: "address" | "split";
    /** In the kit's bottom sheet, whose head is the kit's. */
    sheet?: boolean;
    prefill?: SpawnPrefill;
    continueFrom?: ContinueSource;
    onclose: () => void;
    /** The source chip was deleted: the form stays as a plain New Session. */
    onexitcontinue?: () => void;
  } = $props();

  // The picks are kept with what the form opened on, and read back only for
  // the same; a parked start (a failed one's Reopen) opens on its own.
  const FORM_KEY = "cawco:new-session-form";
  const opened = untrack(() => ({ prefill, continueFrom }));
  const opening = JSON.stringify([placeOf(prefill), continueFrom]);
  const Kept = z.object({
    opening: z.string(),
    picks: SessionDraftSchema,
    step: z.boolean(),
  });
  const left = readJson(FORM_KEY, Kept.nullable(), null, "session");
  const kept = left?.opening === opening ? left : null;
  const reopened = parkedStart(spawning.shown)?.draft;
  const draft = new NewSessionDraft(
    opened,
    reopened ?? kept?.picks,
    !reopened && kept?.step
  );
  const { move } = draft;
  const message = draft.prompt;

  /** This tab's key for the first prompt, kept in the tab so a reload finds it. */
  const promptKey = () => {
    const { shown } = spawning;
    if (shown && parkedStart(shown)) {
      return parkKey(shown);
    }
    let id = stored("session", "cawco:new-session-draft");
    if (!id) {
      id = newId();
      store("session", "cawco:new-session-draft", id);
    }
    return `new-session:${id}`;
  };
  const keptPrompt = keepDraft(message, () => (open ? promptKey() : null));
  $effect(() => {
    if (!open) {
      return;
    }
    const { picks } = draft;
    if (spawning.shown) {
      keepDraftOf(spawning.shown, { ...picks, prompt: message.text });
    } else {
      writeJson(FORM_KEY, { opening, picks, step: move.asked }, "session");
    }
  });

  /** The parked start the form shows: its stage, its failure, what it started. */
  const showing = $derived(open ? parkedStart(spawning.shown) : undefined);
  const busy = $derived(showing?.state === "running");
  let error = $state("");
  const failure = $derived(
    error || (showing?.state === "failed" ? showing.error : "")
  );
  const holdAt = (at: string) => draft.holds.find((one) => one.at === at);
  const lineHold = $derived(holdAt("line"));
  const reading = $derived(
    failure ||
      lineHold?.words ||
      (move.to ? move.reading : draft.folderNote) ||
      (draft.check.pending && !draft.checked ? spawnWords.form.reading : "")
  );
  const informational = $derived(!(failure || lineHold));
  /** Beside Start: why the hub won't take it here and the page that fixes it, Auto as Bypass, Full Send. */
  const notices = $derived.by(() => {
    const list: Notice[] = [];
    const held = holdAt("notice");
    const { refusal } = draft;
    const slug = held?.words === refusal?.words ? refusal?.fix : undefined;
    const tool = `cli-tools#tool-${descriptorOf(draft.harness).tool}`;
    if (slug) {
      const href = `/config/${slug === "cli-tools" ? tool : slug}`;
      const icon = slug === "cli-tools" ? I.IconTerminal : I.IconKey;
      list.push({ title: held?.words ?? "", icon, fix: { slug, href } });
    } else if (held || draft.autoElsewhere) {
      const title =
        held?.words ?? spawnWords.autoElsewhere(speakerName(draft.harness));
      list.push({ title, icon: I.IconShield });
    }
    if (draft.fullSend) {
      const { fullSendOn, fullSendCarried } = spawnWords;
      list.push({
        title: draft.pickedHere ? fullSendOn : fullSendCarried,
        line: draft.fullSend,
        icon: I.IconShield,
      });
    }
    return list;
  });

  // The start the form shows has started: the form leaves for its session.
  $effect(() => {
    if (showing?.state === "started" && showing.target) {
      detach(exitTo(showing.id, showing.target), "exitTo");
    }
  });

  let editor = $state<PromptEditor>();
  /** A folder set with "Use this folder": the prompt takes the keys back. */
  let promptNext = false;
  export function focusPrompt(options?: { typed?: string }): void {
    editor?.focus(options);
  }
  /** Esc in step 2 goes back to the form; anywhere else it closes. */
  export function escapeStep(event: KeyboardEvent): void {
    if (move.step) {
      event.preventDefault();
      back();
    }
  }
  export const title = () => draft.title;

  /** A held press goes nowhere; one held by the folder opens its chip on the field. */
  function start(): void {
    if (busy) {
      return;
    }
    draft.pressed = true;
    const [held] = draft.holds;
    if (held) {
      if (
        held.words === draft.refusal?.words &&
        draft.refusal.about === "where"
      ) {
        draft.popover = look === "address" ? "where" : "location";
      }
      return;
    }
    if (move.moving && !move.step) {
      move.asked = true;
      draft.popover = null;
      return;
    }
    const id = startSession(draft, spawning.shown);
    keptPrompt.discard();
    unstore("session", FORM_KEY);
    spawning.shown = id;
    draft.popover = null;
  }
  function back(): void {
    move.asked = false;
    error = "";
    focusPrompt();
  }
  function forget(): void {
    message.text = "";
    message.dropAttachments();
    keptPrompt.discard();
  }
  /** Cancel: the prompt, the picks and the failed start the form shows go. */
  function cancel(): void {
    forget();
    unstore("session", FORM_KEY);
    if (spawning.shown) {
      dropStart(spawning.shown);
    }
    onclose();
  }
  /** Cancel while a continuation runs: the hub stops it, and the form closes. */
  async function cancelContinue(): Promise<void> {
    try {
      await cancelContinuation(showing?.job ?? "");
      cancel();
    } catch (cause) {
      error = failureWords(cause);
    }
  }
  /** The new tab rises from Start while the form's exit plays over it. */
  async function exitTo(id: string, target: string): Promise<void> {
    handOver("session:new", `session:${target}`);
    forget();
    dropStart(id);
    onclose();
    await tick();
    await goto(conversationHref(target, boardStore.instanceIndex));
  }

  const pop = (chip: Chip) => ({
    open: draft.popover === chip,
    onchange: (value: boolean) => {
      draft.popover = value ? chip : null;
    },
  });
  /** `@` adds a machine or picks a project; `/` lists what the session opens with. */
  function menuItems(type: "@" | "/", query: string): MenuItem[] {
    const { kinds } = spawnWords.form;
    const hit = (name: string) =>
      name.toLowerCase().includes(query.toLowerCase());
    if (type === "/") {
      return draft.commands
        .filter(({ name }) => hit(name))
        .map(({ name, type: is, source }) => ({
          key: `command:${name}`,
          label: `/${name}`,
          kind: is === "skill" ? kinds.skill : (source ?? kinds.command),
          icon: is === "skill" ? I.IconStars : I.IconTerminal,
          hue: markColour(markHue(name)),
          serial: `/${name}`,
          apply: () => undefined,
        }));
    }
    const machines = draft.machineItems.filter((row) => row.online);
    return [
      ...machines.map(({ id, name, icon, hue }) => ({
        key: `machine:${id}`,
        label: name,
        kind: kinds.machine,
        icon,
        hue,
        serial: `@${name}`,
        apply: () => draft.addMachine(id),
      })),
      ...draft.projectItems.map((row) => ({
        key: `project:${row.id}:${row.machineId}`,
        label: row.name,
        kind: kinds.project,
        icon: I.IconToolFiles,
        hue: row.hue,
        serial: `@${row.name}`,
        apply: () => draft.pickProject(row),
      })),
    ].filter((one) => hit(one.label));
  }
  async function createProject({ name, path }: { name: string; path: string }) {
    const machineId = draft.machineIds[0] ?? "";
    const made = await projectAtFolder({ machineId, cwd: path, name });
    // The folder may have joined a project whose primary place is elsewhere.
    draft.pickProject({ ...made.place, id: made.id });
  }

  /** Cmd/Ctrl+Enter starts from anywhere in the form. */
  const startKeys = (node: HTMLElement) =>
    on(node, "keydown", (event) => {
      const keys = (event.metaKey || event.ctrlKey) && event.key === "Enter";
      if (keys && !(event.defaultPrevented || event.isComposing)) {
        event.preventDefault();
        start();
      }
    });
  // Only a scroll the person makes shuts the open chip's layer: one the
  // layout makes (the phone turning, the keyboard rising) leaves it.
  let movedAt = Number.NEGATIVE_INFINITY;
  function bodyMoved(event: Event & { currentTarget: HTMLElement }) {
    // The desk's popover is itself a layer, and holds the body.
    const layer = (event.target as Element | null)?.closest?.(
      "[data-kit-layer]"
    );
    if (!layer || layer.contains(event.currentTarget)) {
      movedAt = performance.now();
    }
  }
  function bodyScroll() {
    if (draft.popover && performance.now() - movedAt < 200) {
      draft.popover = null;
    }
  }
  const head = sheetHeadVariants().head({
    class: "gap-space-3 px-space-1 pt-space-1 pb-space-2",
  });
  /** The location's fields, which the location chip and the where chip's Location tab take alike. */
  const location = $derived({
    asked: draft.pressed && draft.refusal?.about === "where",
    dir: move.to ? move.destination : draft.cwd,
    informational,
    locked: move.to ? !move.unlocked : draft.locked,
    machineId: draft.machineIds[0] ?? "",
    machineName: draft.machine?.hostname ?? "",
    mode: draft.repo === undefined ? ("dir" as const) : ("repo" as const),
    oncommit: () => {
      promptNext = true;
      draft.popover = null;
    },
    onclosefocus: () => {
      const toPrompt = promptNext;
      promptNext = false;
      if (toPrompt) {
        focusPrompt();
      }
      return toPrompt;
    },
    ondir: (value: string) => draft.setFolder(value),
    onmode: (value: "dir" | "repo") => draft.setSource(value),
    onoverride: () => draft.unlock(),
    onrepo: (value: string) => {
      draft.repo = value;
    },
    reading,
    repo: draft.repo ?? "",
  });
  const setOptions = {
    onlifetime: (value: boolean) => {
      draft.spinOff = value;
    },
    onclean: (value: boolean) => {
      draft.clean = value;
    },
  };
  const readingMorph = morph({ on: ["data-why", "data-two"] });
  const pair = $derived(draft.continuation?.carry === "summary");
</script>

<div class="contents" {@attach startKeys}>
  {#if sheet}
    {#if move.step}
      <div
        data-slot="back"
        class="flex flex-none pt-sheet-room pb-space-2"
        inert={busy}
      >
        <Button data-vaul-no-drag onclick={back} size="sm" variant="ghost">
          <I.IconChevronLeft />
          <span>{spawnWords.form.back}</span>
        </Button>
      </div>
    {/if}
  {:else}
    <!-- A dialog keeps its one Close last on the head's line (DESIGN.md,
         the kit's LayerClose); in step 2 Back leads it. -->
    <div data-slot="head" class={head} inert={busy}>
      <div class="flex min-w-0 items-center gap-space-3">
        {#if move.step}
          {@render glass(I.IconChevronLeft, spawnWords.form.back, back, "Esc")}
        {/if}
        <h2
          data-slot="title"
          class="type-title m-0 min-w-0 text-tx not-data-wraps:truncate data-wraps:text-balance"
          data-wraps={move.step || undefined}
        >
          <MorphText text={draft.title} wrap={move.step} />
        </h2>
      </div>
      <LayerClose props={{ onclick: onclose, "data-vaul-no-drag": true }} />
    </div>
  {/if}
  <div
    data-slot="body"
    class={[
      "no-scrollbar kit-edge-fade-block group min-h-0 flex-initial overflow-auto",
      sheet
        ? "-mx-space-1 touch-pan-y overscroll-contain rounded-none bg-transparent px-space-1 pb-space-4"
        : "rounded-lg px-space-1 pt-space-4 pb-space-6",
      sheet && !move.step
        ? "pt-ns-body-top scroll-pt-ns-body-top head-fade-scroller"
        : sheet && "pt-space-3",
    ]}
    data-stepped={move.step || undefined}
    data-vaul-no-drag
    inert={busy}
    onscroll={bodyScroll}
    ontouchmove={bodyMoved}
    onwheel={bodyMoved}
  >
    <NsPopoverGroup {open}>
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
              inert={move.step}
            >
              {#if draft.fork}
                <!-- A fork runs where its conversation is: said, not offered. -->
                <!-- Where it runs, on a line of its own on a desk: a chip whose words
                     change (the location's, between a folder and a repository)
                     gives way within it, cut short, and never moves another
                     chip to the next line. -->
                <div
                  data-slot="where"
                  class="flex min-w-0 basis-full items-center gap-space-2 *:shrink-0 *:last:min-w-0 *:last:shrink max-phone:flex-wrap"
                >
                  {@render fixed(
                    I.IconServerSquare,
                    draft.machineName,
                    draft.machineName,
                    "text-label-cyan"
                  )}
                  {@render fixed(I.IconFolderOpen, tilde(draft.fork.cwd))}
                </div>
                {@render fixed(I.IconFire, spawnWords.lifetime.ephemeral)}
              {:else if look === "address"}
                <WhereChip
                  {...pop("where")}
                  home={draft.machine?.home}
                  {location}
                  machines={draft.machineItems}
                  onclear={() => draft.clearProject()}
                  oncreate={createProject}
                  onpick={(row) => draft.pickProject(row)}
                  ontoggle={(id) => draft.toggleMachine(id)}
                  pressed={draft.pressed}
                  projectId={draft.projectId}
                  projects={draft.projectItems}
                  selected={draft.machineIds}
                  startsIn={draft.sourceProject?.name}
                />
                <!-- Lifetime and context stand in the row only once changed. -->
                {#if draft.spinOff}
                  <LifetimeChip
                    {...pop("lifetime")}
                    ephemeral={draft.spinOff}
                    onlifetime={setOptions.onlifetime}
                  />
                {/if}
                {#if draft.clean && !continueFrom}
                  <ContextChip
                    {...pop("context")}
                    clean={draft.clean}
                    onclean={setOptions.onclean}
                  />
                {/if}
              {:else}
                <!-- Where it runs, on a line of its own on a desk: a chip whose words
                     change (the location's, between a folder and a repository)
                     gives way within it, cut short, and never moves another
                     chip to the next line. -->
                <div
                  data-slot="where"
                  class="flex min-w-0 basis-full items-center gap-space-2 *:shrink-0 *:last:min-w-0 *:last:shrink max-phone:flex-wrap"
                >
                  <MachinesChip
                    {...pop("machines")}
                    machines={draft.machineItems}
                    ontoggle={(id) => draft.toggleMachine(id)}
                    pressed={draft.pressed}
                    selected={draft.machineIds}
                  />
                  {#if draft.sourceProject}
                    {@const source = draft.sourceProject.name}
                    {@render fixed(
                      I.IconToolFiles,
                      spawnWords.form.startsIn(source),
                      spawnWords.form.startsInWhy(source)
                    )}
                  {:else}
                    <ProjectChip
                      {...pop("project")}
                      home={draft.machine?.home}
                      onclear={() => draft.clearProject()}
                      oncreate={createProject}
                      onpick={(row) => draft.pickProject(row)}
                      projectId={draft.projectId}
                      projects={draft.projectItems}
                    />
                  {/if}
                  <LocationChip {...pop("location")} {...location} />
                </div>
                <!-- A continuation carries its context: only its lifetime is offered. -->
                <OptionsChip
                  {...pop("options")}
                  clean={draft.clean}
                  context={!continueFrom}
                  ephemeral={draft.spinOff}
                  look="chip"
                  {...setOptions}
                />
              {/if}
              <span class="ms-auto inline-flex gap-space-2">
                {#if look === "address" && !draft.fork}
                  <OptionsChip
                    {...pop("options")}
                    clean={draft.clean}
                    context={!continueFrom}
                    ephemeral={draft.spinOff}
                    look="icon"
                    {...setOptions}
                  />
                {/if}
                <AttachButton draft={message} />
              </span>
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
          data-two={move.to !== null || undefined}
          title={reading}
          {@attach readingMorph}
        >
          {#if reading === spawnWords.form.reading}
            <span class="mark-line inline-flex items-center gap-space-2"
              ><LiveDot /><span>{reading}</span></span
            >
          {:else}
            {reading || " "}
          {/if}
        </p>
        <MoveStep {move} />
      </section>
      <hr
        class="mt-space-4 mb-0 mx-0 h-px border-0 bg-ui group-data-stepped:hidden"
      />
      <div
        data-slot="stack"
        class="mt-space-4 grid gap-space-4 group-data-stepped:hidden"
      >
        {#if move.choice.length > 0 && move.from}
          <div in:unfold|global out:unfold>
            <Choice
              label={spawnWords.form.moveFrom}
              onchange={(next) => {
                move.fromPick = next;
              }}
              options={move.choice.map((place) => ({
                value: place.id,
                label: spawnWords.form.moveFromFolder(
                  tilde(place.path),
                  hostOf(place.machineId)
                ),
              }))}
              value={move.from.id}
            />
          </div>
        {/if}
        <ContinueSection
          going={draft.continuation}
          onleave={onclose}
          runsOn={draft.runsOn}
        >
          <div
            class="grid gap-space-2 motion-safe:animate-ns-sec"
            style:--delay={staggered(pair ? 2 : 1)}
          >
            <ModelSection
              {...draft.runsOn}
              account={draft.accounts.length
                ? {
                    accounts: draft.accounts,
                    auto: {
                      id: draft.preview?.accountId ?? null,
                      why: draft.preview?.why ?? "",
                    },
                    value: draft.accountPick,
                    onpick: (id) => {
                      draft.accountPick = id;
                    },
                  }
                : null}
              harness={draft.harness}
              label={continueFrom
                ? spawnWords.form.continueOn
                : spawnWords.form.model}
              model={draft.model}
              onharness={(value) => {
                draft.harnessPick = value;
              }}
              onleave={draft.fork ? undefined : onclose}
              onmodel={(id) => {
                draft.model = id;
              }}
              tools={{
                efforts: draft.efforts,
                effort:
                  draft.effortSent ?? draft.selected?.defaultEffort ?? null,
                effortOff: draft.effortOff,
                oneffort: (level) => {
                  draft.effort = level;
                },
                harness: draft.harness,
                modes: draft.modes,
                permission: draft.settledMode,
                onpermission: (value) => draft.pickMode(value),
              }}
              unavailable={(entry) =>
                draft.continuation?.targetRefusal(entry) ??
                draft.offAccount(entry)}
            />
          </div>
        </ContinueSection>
      </div>
    </NsPopoverGroup>
  </div>
  {#each notices as notice (notice.title)}
    <div
      class="flex-none pt-space-2"
      data-slot="start-notice"
      data-vaul-no-drag
      in:unfold|global
      out:unfold
    >
      <A.Alert icon={notice.icon} role="status" variant="warning">
        <A.AlertTitle>{notice.title}</A.AlertTitle>
        {#if notice.fix}
          <A.AlertDescription>
            <a
              class="rounded-xs text-accent no-underline hover:text-accent"
              href={notice.fix.href}
              onclick={onclose}
            >
              Open {configurePage(notice.fix.slug)}
            </a>
          </A.AlertDescription>
        {:else if notice.line}
          <A.AlertDescription>{notice.line}</A.AlertDescription>
        {/if}
      </A.Alert>
    </div>
  {/each}
  <div class="contents" data-vaul-no-drag>
    <SessionFooter
      {busy}
      busyLabel={showing?.stage || continuationStageWords.starting}
      cancellable={busy && Boolean(showing?.job)}
      disabled={draft.holds.length > 0}
      failed={failure !== ""}
      held={busy ? "" : (holdAt("foot")?.words ?? "")}
      oncancel={busy && showing?.job ? cancelContinue : cancel}
      onstart={start}
      startLabel={draft.startLabel}
    />
  </div>
</div>

{#snippet glass(
  icon: Component,
  label: string,
  onclick: () => void,
  keys?: string
)}
  <BarGlass form="group">
    <BarItem data-vaul-no-drag {icon} {keys} {label} {onclick} />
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
