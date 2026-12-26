<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import {
    isMemoryRole,
    type MemoryScope,
    placedOnly,
    scoped,
    scopeKey,
  } from "@cawco/core/fleet";
  import { machineLabel } from "@cawco/core/machine-names";
  import { shortId } from "@cawco/core/short-id";
  import { memoryWords as words } from "@cawco/core/words/memory";
  import { settled, untrack } from "svelte";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import MarkdownEditor from "#lib/components/features/MarkdownEditor.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconDocument, IconHistory, IconLaptop } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/arrives.js";
  import { failureWords as message } from "#lib/platform/hub-read.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";
  import { goto } from "$app/navigation";
  import {
    adoptMemory,
    adoptMemoryDoc,
    type FleetMemoryRow,
    type FleetMemoryVersion,
    formatBytes,
    memoryHistory,
    memoryVersion,
    peekMemory,
    pushMemory,
    restoreMemory,
    saveMemory,
    saveMemoryDoc,
  } from "../../fleet";
  import { machineOs } from "../../machine";
  import { orderMachines } from "../../rail.svelte";
  import { boardStore, type Machine } from "../../stores/board.svelte";
  import { projectsStore } from "../../stores/projects.svelte";
  import ConflictBox from "../ConflictBox.svelte";
  import { deleteMemory } from "../deletes";
  import { drafts, keepDraft } from "../drafts.svelte";
  import EditorFrame from "../EditorFrame.svelte";
  import EditorSection from "../EditorSection.svelte";
  import MachineCopyRow from "../MachineCopyRow.svelte";
  import { MachineCopies } from "../machine-copies.svelte";
  import {
    byteLength,
    docLabel,
    fileHref,
    fileLabel,
    loadedInto,
    MAIN,
    memoryStateOf,
  } from "../memory";
  import NoMachines from "../NoMachines.svelte";
  import PickerChip from "../PickerChip.svelte";
  import { versionSource } from "../PreviousVersions.svelte";
  import RolloutChip from "../RolloutChip.svelte";
  import ShowAllVersions from "../ShowAllVersions.svelte";
  import { configStore, upsert } from "../store.svelte";
  import { EDITOR_FIELDS } from "./editor-fields";

  /**
   * One memory file: the editor, then what it used to say, then what each
   * machine has. A machine only ever gives back the copy CawCo wrote it, so
   * one edited on the machine itself waits here until it is adopted or
   * overwritten.
   */
  let { path }: { path: string } = $props();

  const store = configStore();
  const HUE = "var(--color-label-cyan)";
  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const LATEST = 5;
  const main = untrack(() => path === MAIN);

  const fleet = $derived(store.fleet.value);
  const saved = $derived<FleetMemoryRow | null>(
    main
      ? (fleet?.memory ?? null)
      : (fleet?.memoryDocs.find((doc) => doc.path === path) ?? null)
  );
  const machines = $derived(orderMachines(boardStore.machines));

  const scopeOf = (row: FleetMemoryRow | null): MemoryScope =>
    row && "scope" in row ? (row.scope ?? {}) : {};

  let text = $state(untrack(() => saved?.content ?? ""));
  /**
   * The sessions a document is loaded into, as the editor holds it: saved
   * with the text. The main file has none; every session loads it.
   */
  const savedScope = $derived(scopeOf(saved));
  /**
   * Held whole: the pickers change only their own field, and a save that
   * moves it sends every field the document has, the ones this editor has no
   * picker for (its delegate types, model, briefer) included. A save of the
   * text alone sends none, so a scope picked elsewhere meanwhile stays.
   */
  let scope = $state<MemoryScope>(untrack(() => ({ ...savedScope })));
  /** The scope the edit started from: its version, as `base` is the text's. */
  let baseScope = $state<MemoryScope>(untrack(() => savedScope));
  const scopeMoved = $derived(scopeKey(scope) !== scopeKey(baseScope));
  // A scope this edit never moved, or moved to the saved one, is the saved one.
  $effect.pre(() => {
    const now = scopeKey(savedScope);
    if (
      scopeKey(baseScope) !== now &&
      (!scopeMoved || scopeKey(scope) === now)
    ) {
      scope = { ...savedScope };
      baseScope = savedScope;
    }
  });
  /**
   * The text the edit started from; null for a kept edit whose text the
   * fleet has moved on from, which differs from it whatever it says.
   */
  let baseText = $state<string | null>(untrack(() => text));
  const textMoved = $derived(text !== baseText);
  const dirty = $derived(textMoved || scopeMoved);
  /**
   * A document scoped to sessions by role, type or model, or a briefer's,
   * reaches its sessions from the hub: it is on no machine.
   */
  const onMachines = $derived(!scoped(savedScope) || placedOnly(savedScope));
  /**
   * The version the edit started from. A save names it, so if the fleet's
   * copy has moved on since (another tab, another day, a draft kept across
   * a reload) the save is refused and the conflict shows, rather than
   * writing over what it never saw. A text this edit never changed, or
   * changed to the saved one, is the saved one, as a scope is.
   */
  let base = $state(untrack(() => saved?.hash));
  $effect.pre(() => {
    const now = saved?.content ?? "";
    if (
      (base !== saved?.hash || baseText !== now) &&
      (!textMoved || text === now)
    ) {
      startFrom(now);
    }
  });
  /** The text's edit starts from the saved version, which reads `now`. */
  function startFrom(now: string) {
    text = now;
    baseText = now;
    base = saved?.hash;
  }
  const kept = keepDraft(
    untrack(() => fileHref(path)),
    EDITOR_FIELDS.memory,
    () =>
      dirty
        ? {
            ...(textMoved ? { text, base } : {}),
            ...(scopeMoved ? { scope, baseScope } : {}),
          }
        : null,
    (back) => {
      if (back.text !== undefined) {
        ({ text, base } = back);
        baseText = base === saved?.hash ? (saved?.content ?? "") : null;
      }
      scope = back.scope ?? scope;
      baseScope = back.baseScope ?? baseScope;
    }
  );
  const bytes = $derived(byteLength(text));
  /** Roughly what this costs a session, at the usual ~4 bytes a token. */
  const tokens = $derived(Math.round(bytes / 4));

  let busy = $state(false);
  /** The save running is "Save mine anyway", over a conflict. */
  let forcing = $state(false);
  let saveFailed = $state(false);
  /** Why the last save was refused (not a conflict): said under the title. */
  let saveProblem = $state<string | null>(null);
  let deleting = $state(false);
  /** Why the last delete was refused: said under the title. */
  let deleteProblem = $state<string | null>(null);
  let conflict = $state<FleetMemoryRow | null>(null);
  /** The sessions the conflict's row loads it into, where this edit picked others. */
  const clashScope = $derived.by((): MemoryScope | null => {
    if (!(conflict && scopeMoved)) {
      return null;
    }
    const latest = scopeOf(conflict);
    return scopeKey(scope) === scopeKey(latest) ? null : latest;
  });
  /** The conflict while the edit still differs from it: one edited to say the same has nothing to settle. */
  const clashText = $derived(
    conflict !== null && textMoved && conflict.content !== text
  );
  const clash = $derived(clashText || clashScope ? conflict : null);

  let box = $state<ConflictBox | null>(null);
  /** The hub has `latest` instead: the box opens on it and comes into view, once its diff's library is in and it is drawn. */
  function refused(latest: FleetMemoryRow) {
    conflict = latest;
    detach(
      settled().then(() => box?.reveal()),
      "reveal"
    );
  }

  /** Puts a row the hub answered with where the section reads it. */
  function stored(row: FleetMemoryRow) {
    if (!fleet) {
      return;
    }
    if (main) {
      fleet.memory = row;
    } else {
      upsert(fleet.memoryDocs, { ...row, path }, (doc) => doc.path === path);
    }
  }

  /** Writes what was edited over the version it started from, or over `latest`, the one a conflict showed. */
  async function write(latest: FleetMemoryRow | null): Promise<boolean> {
    const from = latest ? latest.hash : base;
    if (main) {
      const result = await saveMemory(text, from);
      if (result.ok) {
        stored(result.memory);
        return true;
      }
      refused(result.latest);
      return false;
    }
    const result = await saveMemoryDoc(path, {
      ...(textMoved ? { text: { from, to: text } } : {}),
      ...(scopeMoved
        ? { scope: { from: latest ? scopeOf(latest) : baseScope, to: scope } }
        : {}),
    });
    if (result.ok) {
      stored(result.doc);
      return true;
    }
    refused(result.latest);
    return false;
  }

  /** Saving keeps the editor open on the file, the Save button saying so in place. */
  async function save(over: FleetMemoryRow | null = null) {
    if (busy || !dirty) {
      return;
    }
    busy = true;
    forcing = over !== null;
    saveFailed = false;
    saveProblem = null;
    const sent = { text, scope: scopeKey(scope) };
    try {
      const written = await write(over);
      if (written) {
        // Where it lands is the rollout chip's to say, beside Save.
        conflict = null;
        // What was typed or picked while it was out is the next edit, from
        // the version just saved.
        const now = saved?.content ?? "";
        const typed = text === sent.text ? now : text;
        const picked = scopeKey(scope) === sent.scope ? savedScope : scope;
        startFrom(now);
        text = typed;
        scope = { ...picked };
        baseScope = savedScope;
      }
    } catch (caught) {
      saveFailed = true;
      saveProblem = message(caught);
    } finally {
      busy = false;
      forcing = false;
    }
  }

  function takeLatest() {
    if (!conflict) {
      return;
    }
    stored(conflict);
    startFrom(conflict.content);
    scope = { ...savedScope };
    baseScope = savedScope;
    conflict = null;
  }

  /** Cancel leaves the edits behind: the draft is dropped, not kept. */
  function cancel() {
    kept.drop();
    detach(goto("/config/memory"), "goto");
  }

  /** Delete: at once, with Undo in the toast (deletes.ts). */
  async function remove() {
    deleting = true;
    deleteProblem = null;
    try {
      await deleteMemory(store, path, () => {
        kept.drop();
        return goto("/config/memory");
      });
    } catch (caught) {
      deleting = false;
      deleteProblem = message(caught);
    }
  }

  function keydown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      detach(save(), "save");
    }
  }

  const files = $derived([
    { value: MAIN, label: fileLabel(MAIN) },
    ...(fleet?.memoryDocs ?? []).map((doc) => ({
      value: doc.path,
      label: `${docLabel(doc.path, doc.scope)}${drafts.paths.has(fileHref(doc.path)) ? `, ${words.unsavedShort}` : ""}`,
    })),
  ]);
  const label = $derived(main ? fileLabel(path) : docLabel(path, savedScope));

  /** The scope's two narrowings, each "None" when it names nothing. */
  const ROLE_OPTIONS = [
    { value: "", label: words.none },
    { value: "orchestrator", label: words.orchestrator },
    { value: "leaf", label: words.leaf },
  ];
  const projectOptions = $derived([
    { value: "", label: words.none },
    ...projectsStore.projects
      .map((project) => ({ value: project.id, label: project.name }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ]);
  const pickRole = (next: string) => {
    const { role: _role, ...rest } = scope;
    scope = isMemoryRole(next) ? { ...rest, role: next } : rest;
  };
  /** A project picked toggles in or out; "None" clears them all. */
  const pickProject = (next: string) => {
    const { projectIds: had = [], ...rest } = scope;
    let projectIds: string[] = [];
    if (next) {
      projectIds = had.includes(next)
        ? had.filter((id) => id !== next)
        : [...had, next];
    }
    scope = projectIds.length > 0 ? { ...rest, projectIds } : rest;
  };

  // ── history ──────────────────────────────────────────────────────────
  let versions = $state<FleetMemoryVersion[] | null>(null);
  let historyError = $state<string | null>(null);
  /** The contents editor has drawn the document. */
  let drawn = $state(false);
  let allVersions = $state(false);
  let shown = $state<number | null>(null);
  let contents = $state<Record<number, string>>({});
  let reading = $state<Record<number, boolean>>({});
  let restoring = $state<number | null>(null);
  let restoreFailed = $state<{ id: number; reason: string } | null>(null);
  /** Why a version could not be read, by version: said under its row. */
  let versionProblem = $state<Record<number, string>>({});
  const visibleVersions = $derived(
    allVersions ? (versions ?? []) : (versions ?? []).slice(0, LATEST)
  );

  async function loadHistory() {
    historyError = null;
    try {
      versions = await memoryHistory(main ? undefined : path);
    } catch (caught) {
      historyError = message(caught);
    }
  }
  $effect(() => {
    detach(untrack(loadHistory), "untrack");
  });

  async function openVersion(row: FleetMemoryVersion) {
    if (shown === row.id) {
      shown = null;
      return;
    }
    shown = row.id;
    if (contents[row.id] !== undefined || reading[row.id]) {
      return;
    }
    reading[row.id] = true;
    delete versionProblem[row.id];
    try {
      contents[row.id] = (await memoryVersion(row.id)).content;
    } catch (caught) {
      shown = null;
      versionProblem[row.id] = message(caught);
    } finally {
      delete reading[row.id];
    }
  }

  async function restore(row: FleetMemoryVersion) {
    restoring = row.id;
    restoreFailed = null;
    try {
      // The contents are it now, and the rollout chip says where it lands.
      const landed = await restoreMemory(row.id);
      stored(landed);
      startFrom(landed.content);
      shown = null;
      await loadHistory();
    } catch (caught) {
      restoreFailed = { id: row.id, reason: message(caught) };
    } finally {
      restoring = null;
    }
  }

  // ── per machine ──────────────────────────────────────────────────────
  const copies = new MachineCopies();

  const applied = $derived(
    machines.filter((row) => memoryStateOf(row, path)?.state === "applied")
  );
  const asleep = $derived(applied.filter((row) => row.status !== "online"));

  async function compare(machine: Machine) {
    await copies.compare(machine, async () => {
      const set = await peekMemory(machine.machineId);
      return main
        ? (set?.content ?? null)
        : (set?.docs.find((doc) => doc.path === path)?.content ?? null);
    });
  }

  async function adopt(machine: Machine) {
    await copies.settle(
      machine,
      "adopt",
      () =>
        main
          ? adoptMemory(machine.machineId)
          : adoptMemoryDoc(machine.machineId, path),
      (landed) => {
        // Its row turns "In sync" on the machine's next report.
        stored(landed);
        startFrom(landed.content);
        return loadHistory();
      }
    );
  }

  async function overwrite(machine: Machine) {
    // Its row turns "In sync" on the machine's next report.
    await copies.settle(
      machine,
      "push",
      () => pushMemory(machine.machineId, main ? undefined : path),
      () => undefined
    );
  }

  const SAID: Record<string, string> = {
    applied: words.inSync,
    failed: words.keptOwn,
    removed: words.takenOff,
  };
</script>

<svelte:window onkeydown={keydown} />

<EditorFrame
  canSave={dirty}
  deleteLabel={saved ? words.deleteEverywhere : undefined}
  {deleting}
  failed={saveFailed || clash !== null || deleteProblem !== null}
  oncancel={cancel}
  ondelete={saved ? remove : undefined}
  onsubmit={() => save()}
  saveLabel={words.save}
  saving={busy && !forcing}
  settling={!drawn || (versions === null && historyError === null)}
  title={label}
>
  {#snippet result()}
    {#if saved && onMachines}
      <RolloutChip
        kind={main ? "memory" : "memoryDocs"}
        {machines}
        name={path}
        what={label}
      />
    {/if}
  {/snippet}
  {#snippet header()}
    <div class="flex flex-wrap gap-items">
      <PickerChip
        label={words.file}
        onpick={(next) => goto(fileHref(next))}
        options={files}
        value={path}
      />
      {#if !main}
        <PickerChip
          label={words.role}
          onpick={pickRole}
          options={ROLE_OPTIONS}
          value={scope.role ?? ""}
        />
        <PickerChip
          label={words.projects}
          onpick={pickProject}
          options={projectOptions}
          picked={scope.projectIds ?? []}
        />
      {/if}
    </div>
    <h1 data-slot="title" class="type-title wrap-anywhere text-tx">
      {label}
    </h1>
    {#if !main}
      <p
        class="relative flex flex-wrap gap-x-items gap-y-inside type-meta text-tx-2"
      >
        <span
          >{words.loadedInto(loadedInto(scope, projectsStore.projects))}</span
        >
      </p>
    {/if}
    <p
      data-slot="num"
      class="num relative flex flex-wrap gap-x-items gap-y-inside type-meta text-tx-2"
    >
      <span>{formatBytes(bytes)}</span>
      <span
        class="underline decoration-dotted underline-offset-2"
        title={words.tokensTitle}>{words.tokens(tokens.toLocaleString())}</span
      >
      {#if saved}
        <span
          >{words.savedAgo(
            formatDistanceToNow(new Date(saved.updatedAt))
          )}</span
        >
        <span class="type-code" title={saved.hash}>{shortId(saved.hash)}</span>
      {:else}
        <span>{words.notWritten}</span>
      {/if}
      {#if dirty}
        <span class="font-medium text-tx" in:crossIn out:crossOut
          >{words.unsaved}<span class="ms-items not-any-pointer-fine:hidden"
            >{words.saveShortcut}</span
          ></span
        >
      {/if}
    </p>
    <RowFault again={() => save()} reason={saveProblem} />
    <RowFault again={remove} reason={deleteProblem} />
  {/snippet}

  <EditorSection hue={HUE} icon={IconDocument} label={words.contents}>
    {#if clash}
      <ConflictBox
        {busy}
        failed={saveFailed}
        {forcing}
        onlatest={takeLatest}
        onmine={() => save(clash)}
        bind:this={box}
      >
        {#key clash.hash}
          {#if clashScope}
            <DiffView
              acts={false}
              filePath={path}
              named={false}
              newContent={words.loadedInto(
                loadedInto(scope, projectsStore.projects)
              )}
              oldContent={words.loadedInto(
                loadedInto(clashScope, projectsStore.projects)
              )}
            />
          {/if}
          {#if clashText}
            <DiffView
              filePath={path}
              newContent={text}
              oldContent={clash.content}
            />
          {/if}
        {/key}
      </ConflictBox>
    {/if}
    <!-- The editor is a field (DESIGN.md, Inputs and fields, Field frame):
         the input's raised surface, control edge and extra-small shadow,
         and its border steps to the strong control edge while the text
         inside has focus (theme.css `control-field`). -->
    <InputGroup.Root data-slot="field" look="frame">
      <div class="min-h-80 px-items py-inside">
        <!-- It opens on the draft kept for this file, once that is back. -->
        {#if kept.restored}
          <MarkdownEditor
            {label}
            onready={() => {
              drawn = true;
            }}
            bind:value={text}
          />
        {/if}
      </div>
    </InputGroup.Root>
  </EditorSection>

  <EditorSection hue={HUE} icon={IconHistory} label={words.history}>
    {#if historyError}
      <p class="type-meta text-caution" role="alert">{historyError}</p>
    {:else if versions === null}
      <p data-slot="note" class="type-meta max-w-measure text-tx-2">
        {words.loading}
      </p>
    {:else if versions.length === 0}
      <p data-slot="note" class="type-meta max-w-measure text-tx-2">
        {words.nothingReplaced}
      </p>
    {:else}
      <!-- Rows that come and go (Show all, a new version) go through
           reflow, what follows sliding; a row's compare folds open inside
           it. -->
      <div class="flex flex-col gap-items" {...reflow()}>
        <ul data-slot="list" class="m-0 flex list-none flex-col p-0">
          {#each visibleVersions as row (row.id)}
            <li
              data-slot="entry"
              class="flex flex-col gap-items py-items not-first:border-t not-first:border-t-ui"
              data-flip
            >
              <div
                class="relative flex flex-wrap items-center gap-x-items gap-y-items"
              >
                <span
                  data-slot="memory-editor-label"
                  class="type-meta max-w-measure text-tx"
                  >{formatDistanceToNow(new Date(row.createdAt))}</span
                >
                <span data-slot="note" class="type-meta max-w-measure text-tx-2"
                  >{words.from(versionSource(row.source))}</span
                >
                <span
                  data-slot="note"
                  class="type-meta max-w-measure text-tx-2"
                  title={row.hash}>{shortId(row.hash)}</span
                >
                <span data-slot="note" class="type-meta max-w-measure text-tx-2"
                  >{formatBytes(row.bytes)}</span
                >
                <Button
                  class="ml-auto"
                  onclick={() => openVersion(row)}
                  size="sm"
                  aria-expanded={shown === row.id}
                >
                  {shown === row.id ? words.hide : words.compare}
                </Button>
              </div>
              {#if shown === row.id}
                <!-- The compare folds open (240 / 160); inside, reading
                   cross-fades to the diff as the box follows its height. -->
                <Unfold
                  ><div class="flex flex-col gap-items">
                    <div
                      data-slot="swap"
                      class="relative flex flex-col"
                      {@attach morph()}
                    >
                      {#if reading[row.id]}
                        <p
                          data-slot="note"
                          class="mark-line flex items-center mark-inside type-meta max-w-measure text-tx-2"
                          role="status"
                          in:crossIn
                          out:crossOut
                        >
                          <LiveDot status="loading" /><span
                            >{words.readingVersion}</span
                          >
                        </p>
                      {:else if contents[row.id] !== undefined}
                        <div
                          class="flex flex-col gap-items"
                          in:crossIn
                          out:crossOut
                        >
                          {#key `${row.id}:${saved?.hash ?? ""}`}
                            <DiffView
                              filePath={path}
                              newContent={saved?.content ?? ""}
                              oldContent={contents[row.id]}
                            />
                          {/key}
                          <Button
                            class="self-start"
                            failed={restoreFailed?.id === row.id}
                            label={words.restore}
                            onclick={() => restore(row)}
                            pending={restoring === row.id}
                            pendingLabel={words.restoring}
                            size="sm"
                            variant="neutral"
                          />
                          <RowFault
                            reason={restoreFailed?.id === row.id
                              ? restoreFailed.reason
                              : null}
                          />
                        </div>
                      {/if}
                    </div>
                  </div></Unfold
                >
              {/if}
              <RowFault
                reads
                again={() => openVersion(row)}
                reason={versionProblem[row.id]}
              />
            </li>
          {/each}
        </ul>
        {#if versions.length > LATEST}
          <ShowAllVersions bind:all={allVersions} total={versions.length} />
        {/if}
      </div>
    {/if}
  </EditorSection>

  <!-- A machine holds a copy of the main file and of a linked document
       alone: a scoped one is loaded into sessions, never adopted from one. -->
  {#if !scoped(savedScope)}
    <EditorSection hue={HUE} icon={IconLaptop} label={words.perMachine}>
      {#if machines.length === 0}
        <NoMachines
          line="This file lands on the first machine that registers."
        />
      {:else}
        {#if applied.length > 0}
          <p data-slot="note" class="type-meta max-w-measure text-tx-2">
            {words.inSyncOn(applied.length)}
            {#if asleep.length > 0}
              {words.offlineSync(
                asleep.map((row) => machineLabel(row.hostname)).join(", ")
              )}
            {/if}
          </p>
        {/if}
        <ul data-slot="list" class="m-0 flex list-none flex-col p-0">
          {#each machines as machine, index (machine.machineId)}
            {const item = $derived(memoryStateOf(machine, path))}
            {const online = $derived(machine.status === "online")}
            {const drifted = $derived(item?.state === "failed")}
            <MachineCopyRow
              acts={drifted || !saved}
              {copies}
              detail={drifted ? item?.detail : undefined}
              diff={{
                filePath: path,
                oldContent: saved?.content ?? "",
                hash: saved?.hash ?? "",
              }}
              {drifted}
              {index}
              {machine}
              meta={[
                SAID[item?.state ?? ""] ?? words.notReported,
                machineOs(machine.os).label,
                !online && words.offlineWhenBack,
              ]}
              noCopy={words.noCopy}
              onadopt={() => adopt(machine)}
              oncompare={() => compare(machine)}
              onsend={() => overwrite(machine)}
              reading={words.readingCopy}
              slot="entry"
              swapSlot="swap"
            />
          {/each}
        </ul>
      {/if}
    </EditorSection>
  {/if}
</EditorFrame>
