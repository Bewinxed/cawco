<script lang="ts">
  import { machineLabel } from "@cawco/core/machine-names";
  import { TRACKER_NAMES } from "@cawco/core/trackers";
  import { conditionWords as conditions } from "@cawco/core/words/conditions";
  import { routinesWords as words } from "@cawco/core/words/routines";
  import Field from "#lib/cawco/config/Field.svelte";
  import MachinePick from "#lib/cawco/project/settings/MachinePick.svelte";
  import { readTracker } from "#lib/cawco/project-tasks.js";
  import { boardStore } from "#lib/cawco/stores/board.svelte.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  /**
   * A routine made by hand: what `POST /api/routines` takes, as Caw's own
   * `routine_create` sends it (routines-api `routineFormHub`), so the
   * routine is the same one: each run a delegate, or an orchestrator that
   * delegates the work, run once at once as a test. It opens in the Routines block, over the ledger it lands in
   * (DESIGN.md, The Open Page Rule), and blocks nothing.
   *
   * Its fields, on Configure's editor parts (Field, Input, Textarea, the
   * kit NativeSelect): a name and what each run starts (a delegate, an
   * orchestrator, or no session: File tasks), which decides what stands
   * under it. A session takes what each run does, a condition and the day
   * its checks stop (both optional: a condition makes it a check tasks wait
   * on, hub routines.ts), and the delegate type; File tasks takes the
   * command whose output is filed, and the machines it runs on
   * (MachinePick). Then when. When is a choice of common schedules, as a calendar's repeat
   * picker offers them (every hour; every day, every weekday or every week
   * on a day, at a time), or Custom, its five values typed (when.ts); each
   * writes the expression the API takes. The hub reads the schedule back as
   * it changes, by its own parser: the sentence right under When says it
   * on your clock with its next run, and the strip the ledger draws shows
   * its week. A custom schedule the hub can't read says so in the form's
   * own sentence; the hub's words are for agents. A refused create keeps
   * every word where it was written, and says why and what to do over the
   * commit row. A read of the project's delegate types the hub refused
   * says why under the type, with Retry, which reads them again.
   *
   * The state it stands in is its props (`draft`, `saving`, `failure`,
   * `attempted`), so its states file draws each state from them; what it
   * asks the hub, its states file answers at the network's edge. It
   * follows those props while mounted: each is a writable
   * derived of its prop (svelte.dev/docs/svelte/$derived, "you can
   * temporarily override their values by reassigning them"), so what the
   * person types holds until the prop is set again, and a state set in
   * place on a mounted form is the state it shows.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import {
    NativeSelect,
    NativeSelectOption,
  } from "#lib/components/ui/native-select/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { failureWords, unreachable } from "#lib/platform/hub-read.js";
  import {
    createRoutine,
    previewSchedule,
    type Routine,
    type RoutineDraft,
    readTypeChoices,
    type SchedulePreview,
    type TypeChoice,
  } from "./routines-api";
  import ScheduleStrip from "./ScheduleStrip.svelte";
  import { readerZone, scheduleOf, whenOf } from "./schedule";
  import {
    choiceOf,
    expressionOf,
    FIRST_WHEN,
    REPEATS,
    type Repeat,
    WEEK_DAYS,
    type When,
  } from "./when";

  const primary = claimPrimary();

  let {
    projectId,
    oncreated,
    oncancel,
    draft: opening = {},
    saving: openSaving = false,
    failure: openFailure = null,
    attempted: openAttempted = false,
    focus = true,
  }: {
    projectId: string;
    /** The routine the hub made: the form goes, the ledger shows it. */
    oncreated: (routine: Routine) => void;
    oncancel: () => void;
    /** What its fields hold; its `cron` stands as the choice that writes it. */
    draft?: Partial<RoutineDraft>;
    /** A create is going (its states file). */
    saving?: boolean;
    /** A create was refused, in these words (its states file). */
    failure?: string | null;
    /** Create was pressed: every blank field says what it needs (its states file). */
    attempted?: boolean;
    /** Its name field takes the focus as it opens. */
    focus?: boolean;
  } = $props();

  /** What a run can start, in the order the form offers them. */
  const TARGETS = ["delegate", "orchestrator", "tasks"] as const;

  /** How long typing rests before the schedule is read back. */
  const PREVIEW_SETTLE_MS = 250;

  /** Its fields as the person edits them: a fresh copy of `draft` each time the prop is set. */
  const draft = $derived.by(() => {
    const fields = $state({
      name: opening.name ?? "",
      prompt: opening.prompt ?? "",
      timeZone: opening.timeZone ?? readerZone(),
      delegateType: opening.delegateType ?? null,
      target: opening.target ?? "delegate",
      check: opening.check ?? "",
      /** The machines picked; null: none yet, so a fleet of one is its one. */
      checkOn: opening.checkOn ?? (null as string[] | null),
      condition: opening.condition ?? "",
      /** The day its condition's checks stop, as the date field holds it ("2026-12-01"); blank: never. */
      until:
        opening.deadline === null || opening.deadline === undefined
          ? ""
          : new Date(opening.deadline).toISOString().slice(0, 10),
    });
    return fields;
  });
  /** When it runs, as the person edits it: the choice that writes `draft.cron` each time the prop is set. */
  const when = $derived.by(() => {
    const chosen = $state<When>(
      opening.cron ? choiceOf(opening.cron) : { ...FIRST_WHEN }
    );
    return chosen;
  });
  let saving = $derived(openSaving);
  let failure = $derived<string | null>(openFailure);
  /** Create was pressed: every blank field says what it needs. */
  let attempted = $derived(openAttempted);
  let touched = $state<
    Record<"name" | "prompt" | "command" | "time" | "custom", boolean>
  >({
    name: false,
    prompt: false,
    command: false,
    time: false,
    custom: false,
  });

  /** Its runs start no session: what its command prints is filed as tasks. */
  const files = $derived(draft.target === "tasks");

  // --- the machines a command runs on --------------------------------------------

  /** How many machines go by each hostname: one shared names none of them. */
  const hosts = $derived(
    boardStore.machines.reduce(
      (seen, { hostname }) => seen.set(hostname, (seen.get(hostname) ?? 0) + 1),
      new Map<string, number>()
    )
  );
  const machines = $derived(
    boardStore.machines
      .map((row) => ({
        // Named in the routine's file as the person knows it.
        id: hosts.get(row.hostname) === 1 ? row.hostname : row.machineId,
        name: machineLabel(row.hostname),
        online: row.status === "online",
        os: row.os,
        home: row.home ?? "",
      }))
      .toSorted((a, b) => Number(b.online) - Number(a.online))
  );
  const checkOn = $derived(
    draft.checkOn ??
      (machines.length === 1 ? machines.map((one) => one.id) : [])
  );

  // --- the tracker its tasks don't go to ------------------------------------------

  /** The tracker the project sends its tasks to, by name; null: none, or not read. */
  let sendsTo = $state<string | null>(null);
  $effect(() => {
    if (!files) {
      return;
    }
    let live = true;
    readTracker(projectId).then(
      ({ binding, tracker }) => {
        if (live) {
          sendsTo =
            binding?.direction === "both" ? TRACKER_NAMES[tracker] : null;
        }
      },
      () => {
        // The rule holds whether or not the line can say it.
        if (live) {
          sendsTo = null;
        }
      }
    );
    return () => {
      live = false;
    };
  });
  /** What creating it does at once, and where what it files stays. */
  const atOnce = $derived.by(() => {
    if (!files) {
      return words.testRun;
    }
    return sendsTo === null
      ? words.testRunFiles
      : `${words.testRunFiles} ${words.filesStay(sendsTo)}`;
  });

  // --- the project's delegate types -------------------------------------------

  let types = $state<TypeChoice[]>([]);
  let typesProblem = $state<string | null>(null);
  /** Retry pressed under a read the hub refused: the types are read again. */
  let typesAsked = $state(0);
  $effect(() => {
    const id = projectId;
    if (typesAsked < 0) {
      return;
    }
    let live = true;
    readTypeChoices(id)
      .then((catalog) => {
        if (live) {
          types = catalog;
          typesProblem = null;
        }
      })
      .catch((error: unknown) => {
        if (live) {
          typesProblem = words.typesUnread(failureWords(error));
        }
      });
    return () => {
      live = false;
    };
  });
  const chosenType = $derived(
    types.find((type) => type.name === draft.delegateType) ?? null
  );

  // --- the schedule, read back by the hub ---------------------------------------

  const cron = $derived(expressionOf(when));
  const custom = $derived(when.repeat === "custom");
  const timed = $derived(
    when.repeat === "day" ||
      when.repeat === "weekdays" ||
      when.repeat === "week"
  );

  /** The hub's read of the schedule as it stands, or that it can't read it. */
  let scheduleRead = $state<
    | { key: string; cron: string; zone: string; preview: SchedulePreview }
    | { key: string; unread: true }
    | null
  >(null);
  const scheduleKey = $derived(`${cron}\u0000${draft.timeZone}`);
  $effect(() => {
    const key = scheduleKey;
    const [expression, zone] = [cron, draft.timeZone];
    if (expression === "") {
      scheduleRead = null;
      return;
    }
    let live = true;
    const settle = setTimeout(() => {
      previewSchedule(expression, zone)
        .then((answer) => {
          if (live) {
            scheduleRead = { key, cron: expression, zone, preview: answer };
          }
        })
        .catch((error: unknown) => {
          // A hub that didn't answer read nothing: Create checks it again.
          if (live) {
            scheduleRead = unreachable(error) ? null : { key, unread: true };
          }
        });
    }, PREVIEW_SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(settle);
    };
  });
  /** Whether the hub refused what the fields hold now; an older read says nothing. */
  const unread = $derived(
    scheduleRead?.key === scheduleKey && "unread" in scheduleRead
  );

  /**
   * The last schedule the hub read, kept on screen while it reads the next
   * one, so the read-back changes in place instead of folding away and back.
   * Gone only when there is nothing to read back: an empty schedule (the
   * read cleared at once), one the hub can't read, or a hub that didn't
   * answer.
   */
  const shownRead = $derived(
    scheduleRead && "preview" in scheduleRead ? scheduleRead : null
  );
  /** The read-back: its words on your clock (the ledger's, else the hub's), its next run, the strip's runs. */
  const readBack = $derived.by(() => {
    if (!shownRead) {
      return null;
    }
    const { preview } = shownRead;
    const [next] = preview.nextRuns;
    const said =
      next === undefined
        ? null
        : scheduleOf(shownRead.cron, shownRead.zone, next);
    const label =
      said === null || said.raw
        ? preview.words
        : [said.words, said.local].filter(Boolean).join(", ");
    const nextRun =
      next === undefined ? words.noRunThisWeek : words.nextRunAt(whenOf(next));
    return {
      label,
      line: `${label}. ${nextRun}`,
      runs: preview.nextRuns,
      cut: preview.nextRunsCut,
      /** The hub is still reading what the fields hold now. */
      reading: shownRead.key !== scheduleKey,
    };
  });
  /** The strip's now, taken with each read. */
  const now = $derived(shownRead ? Date.now() : 0);

  // --- what each field still needs ---------------------------------------------------

  const shown = (field: keyof typeof touched) => attempted || touched[field];
  const nameProblem = $derived.by(() => {
    const name = draft.name.trim();
    return name === "" && shown("name") ? words.needsName : undefined;
  });
  const promptProblem = $derived(
    draft.prompt.trim() === "" && shown("prompt")
      ? words.needsPrompt
      : undefined
  );
  const commandProblem = $derived(
    draft.check.trim() === "" && shown("command")
      ? words.needsCommand
      : undefined
  );
  const machineProblem = $derived(
    attempted && checkOn.length === 0 ? words.needsMachine : undefined
  );
  const timeProblem = $derived(
    timed && cron === "" && shown("time") ? words.needsTime : undefined
  );
  const customProblem = $derived.by((): string | undefined => {
    if (!custom) {
      return;
    }
    if (cron === "") {
      return shown("custom") ? words.needsCustom : undefined;
    }
    return unread ? words.customUnread : undefined;
  });
  /** The day its condition's checks stop, as the end of that day on your clock; null: none. */
  const deadline = $derived(
    draft.until ? new Date(`${draft.until}T23:59:59`).getTime() : null
  );
  const deadlineProblem = $derived.by((): string | undefined => {
    if (deadline === null) {
      return;
    }
    if (draft.condition.trim() === "") {
      return conditions.deadlineNeedsCondition;
    }
    return deadline <= Date.now() ? conditions.deadlinePast : undefined;
  });
  /** A common schedule is always readable: a refusal is its zone's. */
  const zoneProblem = $derived(
    unread && !custom ? words.zoneUnread : undefined
  );
  /** What its runs take is given: the command and where it runs, or a session's prompt and a day that stands. */
  const runnable = $derived(
    files
      ? draft.check.trim() !== "" && checkOn.length > 0
      : draft.prompt.trim() !== "" && deadlineProblem === undefined
  );
  const ready = $derived(
    draft.name.trim() !== "" && runnable && cron !== "" && !unread
  );

  /** The zones a schedule may be read in, yours among them. */
  const zones = (() => {
    const all = new Set(Intl.supportedValuesOf("timeZone"));
    all.add(readerZone());
    return [...all].sort();
  })();

  let nameField = $state<HTMLInputElement | null>(null);
  $effect(() => {
    if (focus) {
      nameField?.focus();
    }
  });

  /** The form, for the first field that still needs something. */
  let form = $state<HTMLFormElement | null>(null);

  /** What a refused create says to do: try again, or the field to change. */
  function refusal(error: unknown): string {
    if (unreachable(error)) {
      return words.createFailed(failureWords(error), words.fixTryAgain);
    }
    const said = failureWords(error);
    const lower = said.toLowerCase();
    if (lower.includes("schedule") || lower.includes("time zone")) {
      return words.createFailed(words.scheduleUnread, words.fixWhen);
    }
    if (lower.includes("delegate type")) {
      return words.createFailed(said, words.fixType);
    }
    if (files && lower.startsWith("check")) {
      return words.createFailed(said, words.fixCommand);
    }
    if (lower.startsWith("name")) {
      return words.createFailed(said, words.fixName);
    }
    if (lower.startsWith("prompt")) {
      return words.createFailed(said, words.fixPrompt);
    }
    return words.createFailed(said, words.fixTryAgain);
  }

  async function create(event: SubmitEvent) {
    event.preventDefault();
    attempted = true;
    if (!ready) {
      form
        ?.querySelector<HTMLElement>(
          "[aria-invalid='true'], [data-invalid] [role='checkbox']"
        )
        ?.focus();
      return;
    }
    if (saving) {
      return;
    }
    saving = true;
    failure = null;
    try {
      const { until: _, ...fields } = draft;
      oncreated(
        await createRoutine(projectId, { ...fields, checkOn, cron, deadline })
      );
    } catch (error) {
      failure = refusal(error);
    } finally {
      saving = false;
    }
  }
</script>

<form
  bind:this={form}
  data-slot="routine-form"
  aria-label={words.newRoutine}
  class="@container flex w-full max-w-measure min-w-0 flex-col gap-groups"
  novalidate
  onsubmit={create}
>
  <Field id="routine-name" label={words.nameLabel} problem={nameProblem}>
    <Input
      bind:ref={nameField}
      aria-invalid={nameProblem ? "true" : undefined}
      autocomplete="off"
      id="routine-name"
      onblur={() => {
        touched.name = true;
      }}
      placeholder={words.namePlaceholder}
      bind:value={draft.name}
    />
  </Field>

  <Field
    hint={words.runsHint[draft.target]}
    id="routine-target"
    label={words.runsLabel}
  >
    <NativeSelect id="routine-target" class="w-full" bind:value={draft.target}>
      {#each TARGETS as target (target)}
        <NativeSelectOption value={target}
          >{words.runs[target]}</NativeSelectOption
        >
      {/each}
    </NativeSelect>
  </Field>

  {#if files}
    <Field
      hint={words.commandHint}
      id="routine-command"
      label={words.commandLabel}
      problem={commandProblem}
    >
      <Textarea
        aria-invalid={commandProblem ? "true" : undefined}
        autocomplete="off"
        face="mono"
        id="routine-command"
        onblur={() => {
          touched.command = true;
        }}
        placeholder={words.commandPlaceholder}
        rows={2}
        spellcheck="false"
        bind:value={draft.check}
      />
    </Field>

    <!-- Its machines, labelled as a Field is: a group of checkboxes, which
         no label's `for` can name. -->
    <div
      class="flex min-w-0 flex-col gap-inside"
      data-invalid={machineProblem ? "" : undefined}
      data-slot="machines"
    >
      <span class="type-meta text-tx-2" id="routine-machines"
        >{words.machinesLabel}</span
      >
      <MachinePick
        labelledby="routine-machines"
        {machines}
        multiple
        onpick={(next) => {
          draft.checkOn = next;
        }}
        value={checkOn}
      />
      {#if machineProblem}
        <Unfold
          ><span class="type-meta text-danger" role="alert"
            >{machineProblem}</span
          ></Unfold
        >
      {/if}
    </div>
  {:else}
    <Field
      id="routine-prompt"
      label={words.promptLabel}
      problem={promptProblem}
    >
      <Textarea
        aria-invalid={promptProblem ? "true" : undefined}
        id="routine-prompt"
        onblur={() => {
          touched.prompt = true;
        }}
        placeholder={words.promptPlaceholder}
        rows={3}
        bind:value={draft.prompt}
      />
    </Field>

    <!-- Its condition and the day its checks stop, two to a row where they
         hold: a condition makes it a check tasks wait on. -->
    <div class="grid min-w-0 gap-items @sm:grid-cols-2">
      <Field
        hint={conditions.conditionHint}
        id="routine-condition"
        label={conditions.conditionLabel}
      >
        <Input
          autocomplete="off"
          id="routine-condition"
          placeholder={conditions.conditionPlaceholder}
          bind:value={draft.condition}
        />
      </Field>
      <Field
        hint={conditions.deadlineHint}
        id="routine-deadline"
        label={conditions.deadlineLabel}
        problem={deadlineProblem}
      >
        <Input
          aria-invalid={deadlineProblem ? "true" : undefined}
          id="routine-deadline"
          type="date"
          bind:value={draft.until}
        />
      </Field>
    </div>

    <Field
      hint={typesProblem ? typesUnread : chosenType?.description}
      id="routine-type"
      label={words.typeLabel}
    >
      <NativeSelect
        id="routine-type"
        class="w-full"
        bind:value={
          () => draft.delegateType ?? "",
          (next: string) => {
            draft.delegateType = next === "" ? null : next;
          }
        }
      >
        <NativeSelectOption value="">{words.typeHubPick}</NativeSelectOption>
        <!-- The type the draft names, while the hub's read hasn't named it
             (refused, or not back yet): kept as chosen, never shown blank. -->
        {#if draft.delegateType && !chosenType}
          <NativeSelectOption value={draft.delegateType}
            >{draft.delegateType}</NativeSelectOption
          >
        {/if}
        {#each types as type (type.name)}
          <NativeSelectOption value={type.name}>{type.name}</NativeSelectOption>
        {/each}
      </NativeSelect>
    </Field>
  {/if}

  <!-- When: its choice, then what that choice asks (the day, the time, or
       the custom schedule's five values), and the time zone it is read in,
       two to a row where they hold and one where they don't; right under
       them, the hub's read-back in words, then its week on the strip. -->
  <div data-slot="when" class="flex min-w-0 flex-col gap-items">
    <div class="grid min-w-0 gap-items @sm:grid-cols-2">
      <Field id="routine-repeat" label={words.whenLabel}>
        <NativeSelect
          id="routine-repeat"
          class="w-full"
          bind:value={
            () => when.repeat,
            (next: Repeat) => {
              when.repeat = next;
            }
          }
        >
          {#each REPEATS as repeat (repeat)}
            <NativeSelectOption value={repeat}
              >{words.repeats[repeat]}</NativeSelectOption
            >
          {/each}
        </NativeSelect>
      </Field>
      {#if when.repeat === "week"}
        <Field id="routine-day" label={words.dayLabel}>
          <NativeSelect
            id="routine-day"
            class="w-full"
            bind:value={
              () => String(when.day),
              (next: string) => {
                when.day = Number(next);
              }
            }
          >
            {#each WEEK_DAYS as day (day)}
              <NativeSelectOption value={String(day)}
                >{words.dayNames[day]}</NativeSelectOption
              >
            {/each}
          </NativeSelect>
        </Field>
      {/if}
      {#if timed}
        <Field id="routine-time" label={words.timeLabel} problem={timeProblem}>
          <Input
            aria-invalid={timeProblem ? "true" : undefined}
            id="routine-time"
            onblur={() => {
              touched.time = true;
            }}
            step={60}
            type="time"
            bind:value={when.time}
          />
        </Field>
      {/if}
      {#if custom}
        <div class="min-w-0 @sm:col-span-2">
          <Field
            hint={words.customHint}
            id="routine-custom"
            label={words.customLabel}
            problem={customProblem}
          >
            <Input
              aria-invalid={customProblem ? "true" : undefined}
              autocomplete="off"
              face="mono"
              id="routine-custom"
              onblur={() => {
                touched.custom = true;
              }}
              placeholder={words.customPlaceholder}
              spellcheck="false"
              bind:value={when.custom}
            />
          </Field>
        </div>
      {/if}
      <Field id="routine-zone" label={words.zoneLabel} problem={zoneProblem}>
        <NativeSelect
          id="routine-zone"
          class="w-full"
          bind:value={draft.timeZone}
        >
          {#each zones as zone (zone)}
            <NativeSelectOption value={zone}>{zone}</NativeSelectOption>
          {/each}
        </NativeSelect>
      </Field>
    </div>
    {#if readBack}
      <Unfold
        ><div data-slot="read-back" class="flex min-w-0 flex-col gap-items">
          <!-- One paragraph through MorphText (The Steady Swap Rule): a new
             read changes its words and next run in place. -->
          <p
            class="num m-0 type-body text-pretty text-tx"
            aria-busy={readBack.reading || undefined}
          >
            <MorphText text={readBack.line} wrap />
          </p>
          {#if readBack.runs.length > 0}
            <ScheduleStrip
              label={readBack.label}
              {now}
              runs={readBack.runs}
              cut={readBack.cut}
            />
          {/if}
        </div></Unfold
      >
    {/if}
  </div>

  {#snippet typesUnread()}
    <!-- Why the types couldn't be read, and the way back: Retry reads
         them again, a link in the quiet tone: Create is the form's one
         coral. -->
    {typesProblem}
    <Button
      onclick={() => {
        typesAsked += 1;
      }}
      pad="none"
      size="xs"
      tone="quiet"
      type="button"
      variant="link">{words.retry}</Button
    >
  {/snippet}

  <!-- The commit row: what creating it does at once, in plain words; why
       a create was refused and what to do; then Cancel and Create. -->
  <div data-slot="commit" class="flex min-w-0 flex-col gap-items">
    <p class="m-0 max-w-measure type-body text-pretty text-tx">
      {atOnce}
    </p>
    {#if failure}
      <Unfold
        ><p
          data-slot="form-failure"
          class="m-0 max-w-measure type-body text-pretty wrap-anywhere text-danger"
          role="alert"
        >
          {failure}
        </p></Unfold
      >
    {/if}
    <div class="flex min-w-0 flex-wrap justify-end gap-items">
      <Button
        disabled={saving}
        onclick={oncancel}
        type="button"
        variant="neutral">{words.cancel}</Button
      >
      <Button
        {primary}
        failed={failure !== null}
        label={words.createRoutine}
        pending={saving}
        pendingLabel={words.creating}
        type="submit"
      />
    </div>
  </div>
</form>
