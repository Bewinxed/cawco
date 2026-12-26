<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { quote } from "@cawco/providers/quote";
  import { type Component, tick, untrack } from "svelte";
  import { z } from "zod";
  import { SessionDraftSchema } from "#lib/cawco/stored-shapes.js";
  import * as A from "#lib/components/ui/alert/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  /**
   * The New Session form: its prompt, the chips that say where it runs, the
   * model and its run, and Start. Its frame (NewSessionPopover, the sheet
   * under 640px) makes a new form for each opening. Start parks the start
   * (start-session.svelte.ts), which outlives the form; only Cancel drops
   * what the form holds. Its picks and prompt are kept in the tab as they
   * change, so a reload opens it again as it was.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { sheetHeadVariants } from "#lib/components/ui/drawer/sheet-head.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { LayerClose } from "#lib/components/ui/layer-close/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import * as I from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { handOver } from "#lib/platform/motion/share.svelte.js";
  import { openField } from "#lib/platform/open-field.js";
  import {
    readJson,
    stored,
    unstore,
    writeJson,
  } from "#lib/platform/storage.js";
  import { goto } from "$app/navigation";
  import Choice from "../config/Choice.svelte";
  import {
    cancelContinuation,
    continuationStageWords,
    continuing,
  } from "../continue.svelte";
  import { startFixWay } from "../harness-offer.svelte";
  import { conversationHref } from "../links";
  import { markColour, markHue } from "../mark";
  import { boardStore } from "../stores/board.svelte";
  import { projectAtFolder } from "../stores/projects.svelte";
  import { equal } from "../stores/same";
  import AttachButton from "../transcript/AttachButton.svelte";
  import AttachmentChips from "../transcript/AttachmentChips.svelte";
  import { keepDraft } from "../transcript/keep-draft.svelte";
  import { speakerName } from "../transcript/speaker";
  import ContinueSection from "./ContinueSection.svelte";
  import LocationChip from "./LocationChip.svelte";
  import LocationSection from "./LocationSection.svelte";
  import MachinesChip from "./MachinesChip.svelte";
  import ModelSection from "./ModelSection.svelte";
  import MoveStep from "./MoveStep.svelte";
  import { hostOf, tilde } from "./machine-rows";
  import NsPopoverGroup from "./NsPopoverGroup.svelte";
  import {
    FORM_KEY,
    PROMPT_BOX,
    placeOf,
    spawning,
  } from "./new-session.svelte";
  import { type Chip, NewSessionDraft } from "./new-session-draft.svelte";
  import type { ContinueSource, MenuItem, SpawnPrefill } from "./ns-types";
  import ProjectChip from "./ProjectChip.svelte";
  import PromptEditor from "./PromptEditor.svelte";
  import { dropStart, keepDraftOf, parkKey } from "./parked.svelte";
  import { parkedStart } from "./parked-list.svelte";
  import SessionFooter from "./SessionFooter.svelte";
  import StartSettings from "./StartSettings.svelte";
  import { startSession } from "./start-session.svelte";

  interface Notice {
    /**
     * Where it stands: over Start; under the model list, in the form's
     * scroll, so it takes none of the list's room; or nowhere, where the
     * list says it in its own place, with the same way on.
     */
    at: "start" | "model" | "list";
    fix?: { label: string; href: string };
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
  }: {
    open: boolean;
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
  const opened = untrack(() => ({ prefill, continueFrom }));
  const openingOf = (where?: SpawnPrefill, source?: ContinueSource) =>
    JSON.stringify([placeOf(where), source]);
  const Kept = z.object({
    opening: z.string(),
    picks: SessionDraftSchema,
    step: z.boolean(),
  });
  const left = readJson(FORM_KEY, Kept.nullable(), null, "session");
  // Read field for field: what the form opened on comes back from the tab's
  // storage with its keys in the schema's order, never its opener's.
  const opening = JSON.parse(untrack(() => openingOf(prefill, continueFrom)));
  const kept = left && equal(JSON.parse(left.opening), opening) ? left : null;
  const reopened = parkedStart(spawning.shown)?.draft;
  const draft = new NewSessionDraft(
    opened,
    reopened ?? kept?.picks,
    !reopened && kept?.step
  );
  const { move } = draft;
  const message = draft.prompt;

  /** Where the first prompt is kept: the parked start's the form shows, or the form's own. */
  const promptKey = () => {
    const { shown } = spawning;
    return shown && parkedStart(shown) ? parkKey(shown) : PROMPT_BOX;
  };
  /** Before every tab's prompt was in one box, the name of this tab's. */
  const NAMED = "cawco:new-session-draft";
  const keptPrompt = keepDraft(message, () => (open ? promptKey() : null), {
    // A closed tab's prompt was for a session of its own: none is put in a
    // continuation's, nor over a failed start's words.
    offers: () => !(spawning.shown || draft.continueFrom),
    was: () => {
      const named = spawning.shown ? null : stored("session", NAMED);
      if (named) {
        unstore("session", NAMED);
      }
      return named && `new-session:${named}`;
    },
    words: () => reopened?.prompt ?? "",
  });
  $effect(() => {
    if (!open) {
      return;
    }
    const { picks } = draft;
    if (spawning.shown) {
      keepDraftOf(spawning.shown, { ...picks, prompt: message.text });
    } else {
      writeJson(
        FORM_KEY,
        {
          opening: openingOf(prefill, draft.continueFrom),
          picks,
          step: move.asked,
        },
        "session"
      );
    }
  });

  /** The parked start the form shows: its stage, its failure, what it started. */
  const showing = $derived(open ? parkedStart(spawning.shown) : undefined);
  const busy = $derived(showing?.state === "running");
  /** The start the form shows failed: why, over the footer, with what to do with it. */
  const failed = $derived(showing?.state === "failed" ? showing : undefined);
  /** A Cancel the hub refused. */
  let uncancelled = $state("");
  const { couldntContinue, couldntStart, discard } = spawnWords.starting;
  const holdAt = (at: string) => draft.holds.find((one) => one.at === at);
  const lineHold = $derived(holdAt("line"));
  const reading = $derived(
    uncancelled ||
      lineHold?.words ||
      (move.to ? move.reading : draft.folderNote) ||
      (draft.check.pending && !draft.checked ? spawnWords.form.reading : "")
  );
  const informational = $derived(!(uncancelled || lineHold));
  /** Why the hub won't take it here and the page that fixes it, Auto as Bypass, Full Send. */
  const notices = $derived.by(() => {
    const list: Notice[] = [];
    const ofModel = holdAt("model");
    const held = ofModel ?? holdAt("notice");
    const { refusal } = draft;
    const fix = held?.words === refusal?.words ? refusal?.fix : undefined;
    const standsAt = (): Notice["at"] => {
      if (held && draft.refusedInList) {
        return "list";
      }
      // Step 2 of a move has no list to stand under.
      return ofModel && !move.step ? "model" : "start";
    };
    const at = standsAt();
    if (fix) {
      const icon = fix === "cli-tools" ? I.IconTerminal : I.IconKey;
      list.push({
        title: held?.words ?? "",
        icon,
        fix: startFixWay(fix, draft.harness, draft.refusedOn),
        at,
      });
    } else if (held || draft.autoElsewhere) {
      const title =
        held?.words ?? spawnWords.autoElsewhere(speakerName(draft.harness));
      list.push({ title, icon: I.IconShield, at });
    }
    if (draft.fullSend) {
      const { fullSendOn, fullSendCarried } = spawnWords;
      list.push({
        title: draft.pickedHere ? fullSendOn : fullSendCarried,
        line: draft.fullSend,
        icon: I.IconShield,
        at: "start",
      });
    }
    return list;
  });

  /** Beside Start, what the notice under the list asks for. */
  const modelHold = $derived(
    notices.some((one) => one.at === "model")
      ? spawnWords.held.model(draft.model !== "")
      : ""
  );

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
  /** Esc in a step goes back to the form; anywhere else it closes. */
  export function escapeStep(event: KeyboardEvent): void {
    if (placing || move.step) {
      event.preventDefault();
      (placing ? placed : back)();
    }
  }
  /**
   * In the sheet the location is chosen in a step of its own (LocationSection
   * `back`), laid over the form, which keeps its layout and its scroll unseen
   * under it: Back and a folder chosen return to it as it was left. Taken out
   * of the page and put back, it rose in again on every Back, and Safari,
   * whose scroll anchoring measures a box where its animation draws it, moved
   * the form's scroll by what was left of the rise (3 to 8px, iOS 27.3).
   */
  const placing = $derived(sheet && draft.popover === "location" && !move.step);
  let body = $state<HTMLElement>();
  /** The step's field takes the keys where Start waits on it (LocationSection `asked`); else its Back holds the focus, and no keyboard comes. */
  const placeFocus = (node: HTMLElement) => {
    const at = (part: string) => node.querySelector<HTMLElement>(part);
    (at("[data-autofocus]") ?? at("button"))?.focus({ preventScroll: true });
  };
  /** The step goes, its location taken or left as it was: the form as it stood, the focus on the chip that opened it. */
  function placed(): void {
    openField(
      () => {
        draft.popover = null;
      },
      () => body?.querySelector<HTMLElement>("#session-location"),
      // The form stands where it was scrolled: brought into view, the chip
      // moved it.
      { preventScroll: true }
    );
  }
  export const title = () => (placing ? spawnWords.location.name : draft.title);

  /** Start is disabled while anything holds it, so a held press comes only by Cmd or Ctrl+Enter: it goes nowhere, or, held by the folder, opens its chip on the field. */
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
        draft.popover = "location";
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
    uncancelled = "";
    focusPrompt();
  }
  function forget(): void {
    message.text = "";
    message.dropAttachments();
    keptPrompt.discard();
  }
  /** The start the form shows goes, its prompt and picks with it. */
  function cancel(): void {
    forget();
    if (spawning.shown) {
      dropStart(spawning.shown);
    }
    onclose();
  }
  /** A form of its own, the start this one shows left as it is. */
  function another(): void {
    continuing.source = null;
    spawning.shown = null;
    spawning.opening += 1;
    spawning.open = true;
  }
  /** Cancel while a continuation runs: the hub stops it, and the form closes. */
  async function cancelContinue(): Promise<void> {
    try {
      await cancelContinuation(showing?.job ?? "");
      cancel();
    } catch (cause) {
      uncancelled = failureWords(cause);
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

  /** Cmd/Ctrl+Enter starts from anywhere in the form: its card hands on each key pressed in it. */
  export function startKeys(event: KeyboardEvent) {
    const keys = (event.metaKey || event.ctrlKey) && event.key === "Enter";
    if (keys && !(event.defaultPrevented || event.isComposing)) {
      event.preventDefault();
      start();
    }
  }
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
    if (draft.popover && !placing && performance.now() - movedAt < 200) {
      draft.popover = null;
    }
  }
  const head = sheetHeadVariants().head({
    class: "gap-items pb-items",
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
  const readingMorph = morph({ on: ["data-why", "data-two"] });
  const pair = $derived(draft.continuation?.carry === "summary");
</script>

{#if sheet}
  {#if move.step}
    <div
      data-slot="back"
      class="flex flex-none pt-sheet-room pb-items"
      inert={busy}
    >
      {@render leads(back)}
    </div>
  {/if}
{:else}
  <!-- A dialog keeps its one Close last on the head's line (DESIGN.md,
         the kit's LayerClose); in step 2 Back leads it. -->
  <div data-slot="head" class={head}>
    <div class="flex min-w-0 items-center gap-items" inert={busy}>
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
    <LayerClose props={{ onclick: onclose }} />
  </div>
{/if}
<div class={sheet ? "relative flex min-h-0 flex-1 flex-col" : "contents"}>
  {#if placing}
    <div class="absolute inset-0 flex flex-col" {@attach placeFocus}>
      <LocationSection {...location} oncommit={placed} sheet shown>
        {#snippet back()}
          {@render leads(placed)}
        {/snippet}
      </LocationSection>
    </div>
  {/if}
  <div class={["contents", placing && "invisible"]} data-slot="form">
    <div
      data-slot="body"
      class={[
        // It runs to its surface's edges and pads back to the inset, so a lifted
        // control's shadow falls inside its clip.
        "-mx-inset px-inset no-scrollbar kit-edge-fade-block group min-h-0 flex-initial overflow-auto",
        sheet
          ? "touch-pan-y bg-transparent fold-room-groups"
          : // On a desk the prompt stands an item's room under the head, and
            // the stack ends an item's room over the footer, as the owner
            // tuned it.
            "pt-groups desk:pt-items fold-room-groups desk:fold-room-items",
        sheet && move.step && "pt-items",
        // While the location step stands over the form, no head follows it.
        sheet &&
          !move.step &&
          (placing ? "pt-ns-body-top" : "head-fade-scroller-ns-body-top"),
      ]}
      data-stepped={move.step || undefined}
      bind:this={body}
      inert={busy}
      onscroll={bodyScroll}
      ontouchmove={bodyMoved}
      onwheel={bodyMoved}
    >
      <NsPopoverGroup {open}>
        <section
          data-slot="prompt-sec"
          class="relative z-1 grid grid-cols-1 gap-items motion-safe:animate-ns-sec"
        >
          <!-- The prompt needs no heading of its own; a continuation's says
             it is the next step, not a first prompt. -->
          {#if draft.continueFrom}
            <div class="group-data-stepped:hidden">
              <SectionHeader
                hue="var(--color-label-cyan)"
                label={spawnWords.nextStep}
              />
            </div>
          {/if}
          <InputGroup.Root data-slot="composer" look="frame-lg">
            <div class="relative grid grid-cols-1">
              <div class="grid grid-cols-1 group-data-stepped:hidden">
                <PromptEditor
                  lead={draft.continueFrom && {
                    key: "continue-source",
                    harness: draft.continueFrom.harness,
                    label: draft.continueFrom.title,
                    title: draft.continueFrom.title,
                  }}
                  {menuItems}
                  menuUnread={(type) =>
                    type === "/" ? draft.commandsUnread() : undefined}
                  onmenu={(type) => {
                    if (type === "/") {
                      draft.rereadCommands();
                    }
                  }}
                  onleadremove={() => {
                    draft.leaveSource();
                    onexitcontinue?.();
                  }}
                  onpaste={(data) => message.paste(data)}
                  onsubmit={start}
                  bind:this={editor}
                  bind:value={message.text}
                />
                <div class="px-inset"><AttachmentChips draft={message} /></div>
              </div>
              <div
                data-slot="chips"
                class="flex flex-wrap items-center gap-items px-inset pt-items pb-items hit-gap-x-items hit-gap-y-items coarse:gap-y-groups coarse:hit-gap-y-groups"
                inert={move.step}
              >
                {#if draft.fork}
                  <!-- A fork runs where its conversation is: said, not offered. -->
                  <!-- Where it runs, on a line of its own on a desk: a chip whose words
                     change (the location's, between a folder and a repository)
                     gives way within it, cut short, and never moves another
                     chip to the next line. That chip says so itself
                     (`data-gives-way`): a rule asking for the row's last
                     child had WebKit test every element of the page for
                     being a last child, and a box put in beside a long list
                     restyled the whole list. -->
                  <div
                    data-slot="where"
                    class="flex min-w-0 basis-full items-center gap-items *:shrink-0 *:data-gives-way:min-w-0 *:data-gives-way:shrink max-phone:flex-wrap"
                  >
                    {@render fixed(
                      I.IconServerSquare,
                      draft.machineName,
                      draft.machineName,
                      "text-label-cyan"
                    )}
                    {@render fixed(
                      I.IconFolderOpen,
                      tilde(draft.fork.cwd),
                      undefined,
                      undefined,
                      true
                    )}
                  </div>
                  {@render fixed(I.IconFire, spawnWords.lifetime.ephemeral)}
                {:else}
                  <!-- Where it runs, beside Attach: a chip whose words change
                     (the location's, between a folder and a repository)
                     gives way within it, cut short, and never moves another
                     chip to the next line. That chip says so itself
                     (`data-gives-way`): a rule asking for the row's last
                     child had WebKit test every element of the page for
                     being a last child, and a box put in beside a long list
                     restyled the whole list. -->
                  <div
                    data-slot="where"
                    class="flex min-w-0 flex-1 items-center gap-items *:shrink-0 *:data-gives-way:min-w-0 *:data-gives-way:shrink max-phone:flex-wrap"
                  >
                    <MachinesChip
                      {...pop("machines")}
                      machines={draft.machineItems}
                      ontoggle={(id) => draft.toggleMachine(id)}
                      pressed={draft.pressed}
                      selected={draft.machineIds}
                    />
                    {#if draft.sourceProject}
                      {const source = $derived(draft.sourceProject.name)}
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
                    <LocationChip
                      {...pop("location")}
                      {...location}
                      step={sheet}
                    />
                  </div>
                {/if}
                <span class="ms-auto inline-flex"
                  ><AttachButton draft={message} /></span
                >
              </div>
            </div>
          </InputGroup.Root>
          <!-- One line that never changes the card's height; a move's takes two. -->
          <p
            data-slot="reading"
            data-why={Boolean(uncancelled || lineHold) || undefined}
            aria-live="polite"
            class="type-meta m-0 truncate text-danger group-data-stepped:not-data-why:hidden data-informational:text-tx-2 data-two:line-clamp-2 data-two:text-pretty data-two:whitespace-normal"
            data-informational={informational || undefined}
            data-two={move.to !== null || undefined}
            title={reading}
            {@attach readingMorph}
          >
            {#if reading === spawnWords.form.reading}
              <span class="mark-line inline-flex items-center mark-inside"
                ><LiveDot /><span>{reading}</span></span
              >
            {:else}
              {reading || " "}
            {/if}
          </p>
          <MoveStep {move} />
        </section>
        <!-- The rule between the prompt and the model is the stack's own top
           edge, a token's room either side. -->
        <div
          data-slot="stack"
          class="mt-groups grid gap-groups border-t border-ui pt-groups group-data-stepped:hidden"
        >
          {#if move.choice.length > 0 && move.from}
            <Unfold enters
              ><div>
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
              </div></Unfold
            >
          {/if}
          <ContinueSection going={draft.continuation} onleave={onclose}>
            <div
              class="grid motion-safe:animate-ns-sec"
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
                label={draft.continueFrom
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
              {@render said("model")}
            </div>
          </ContinueSection>
        </div>
      </NsPopoverGroup>
    </div>
    {#if failed}
      {const fix = $derived(
        notices.find((one) => one.title === failed.error)?.fix
      )}
      <Unfold class="flex-none" enters
        ><div class="pt-items" data-slot="start-failed">
          <A.Alert variant="destructive">
            <A.AlertTitle
              >{failed.continueFrom
                ? couldntContinue(quote(failed.continueFrom.title))
                : couldntStart()}</A.AlertTitle
            >
            <A.AlertDescription>
              {failed.error}
              {#if fix}
                {@render fixLink(fix)}
              {/if}
            </A.AlertDescription>
            <A.AlertAction>
              <Button onclick={cancel} size="sm" variant="ghost">
                {discard}
              </Button>
              {@render anotherOne()}
            </A.AlertAction>
          </A.Alert>
        </div></Unfold
      >
    {/if}
    {@render said("start")}
    <SessionFooter
      {busy}
      busyLabel={showing?.stage || continuationStageWords.starting}
      cancellable={busy && Boolean(showing?.job)}
      disabled={draft.holds.length > 0}
      failed={uncancelled !== "" || failed !== undefined}
      held={busy ? "" : (holdAt("foot")?.words ?? modelHold)}
      oncancel={cancelContinue}
      onstart={start}
      startLabel={draft.startLabel}
    >
      {#snippet settings()}
        {#if busy}
          {@render anotherOne()}
        {:else}
          <!-- A fork carries its lifetime, a fork or a continuation its
             context: neither is offered there. -->
          <StartSettings
            clean={draft.clean}
            context={!(draft.fork || draft.continueFrom)}
            ephemeral={draft.spinOff}
            lifetime={!draft.fork}
            onclean={(value) => {
              draft.clean = value;
            }}
            onlifetime={(value) => {
              draft.spinOff = value;
            }}
          />
        {/if}
      {/snippet}
    </SessionFooter>
  </div>
</div>

{#snippet leads(onclick: () => void)}
  <!-- On the head's two columns: its chevron under the X, its word under
       the title. -->
  <Button margin="hang-start" {onclick} size="sm" variant="ghost">
    <I.IconChevronLeft class="size-icon-16 w-control-md" />
    <span>{spawnWords.form.back}</span>
  </Button>
{/snippet}
{#snippet said(at: Notice["at"])}
  {#each notices.filter((one) => one.at === at && one.title !== failed?.error) as notice (notice.title)}
    <Unfold class="flex-none" enters
      ><div class="pt-items" data-slot="start-notice">
        <A.Alert icon={notice.icon} role="status" variant="warning">
          <A.AlertTitle>{notice.title}</A.AlertTitle>
          {#if notice.fix}
            <A.AlertDescription>
              {@render fixLink(notice.fix)}
            </A.AlertDescription>
          {:else if notice.line}
            <A.AlertDescription>{notice.line}</A.AlertDescription>
          {/if}
        </A.Alert>
      </div></Unfold
    >
  {/each}
{/snippet}
{#snippet anotherOne()}
  <Button onclick={another} size={busy ? "default" : "sm"} variant="neutral">
    {spawnWords.starting.another}
  </Button>
{/snippet}
{#snippet fixLink(fix: NonNullable<Notice["fix"]>)}
  <a
    class="rounded-xs text-accent no-underline hover:text-accent"
    href={fix.href}
    onclick={onclose}
  >
    {fix.label}
  </a>
{/snippet}

{#snippet glass(
  icon: Component,
  label: string,
  onclick: () => void,
  keys?: string
)}
  <BarGlass form="group">
    <BarItem {icon} {keys} {label} {onclick} />
  </BarGlass>
{/snippet}
{#snippet fixed(
  icon: Component<{ class?: string }>,
  label: string,
  title = label,
  ink = "text-label-orange",
  givesWay = false
)}
  {const Icon = $derived(icon)}
  <span
    data-gives-way={givesWay || undefined}
    data-variant="static"
    class={chipVariants({ variant: "setting", class: "min-w-0" })}
    {title}
  >
    <Icon class={ink} />
    <span data-slot="chip-label">{label}</span>
  </span>
{/snippet}
