<script lang="ts">
  /**
   * The session review (hub session-review.ts), in its section's card
   * (SettingsView): its switch, the scheduled runs on or off, its line
   * saying what a review does; the model and effort every run takes, a
   * review asked of Caw included; and, while on, when it runs, as the
   * routine form asks it (routines/when.ts): every day, every weekday or
   * every week on a day, at a time, in the reader's zone. A schedule set on
   * Routines past those reads as Custom. Each change moves at the press
   * (changes.ts `withAsked`); a refusal stands under the switch with Retry.
   */
  import { EFFORT_LEVELS, type EffortLevel } from "@cawco/core/harness/kinds";
  import { routinesWords } from "@cawco/core/words/routines";
  import { sessionReviewWords as words } from "@cawco/core/words/session-review";
  import { settingsViewWords } from "@cawco/core/words/settings-view";
  import Field from "#lib/cawco/config/Field.svelte";
  import RowList from "#lib/cawco/config/RowList.svelte";
  import SectionRow from "#lib/cawco/config/SectionRow.svelte";
  import ModelCombobox from "#lib/cawco/ModelCombobox.svelte";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { readerZone } from "#lib/cawco/routines/schedule.js";
  import {
    choiceOf,
    expressionOf,
    REPEATS,
    type Repeat,
    WEEK_DAYS,
    type When,
  } from "#lib/cawco/routines/when.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import {
    NativeSelect,
    NativeSelectOption,
  } from "#lib/components/ui/native-select/index.js";
  import { IconStars } from "#lib/icons.js";
  import type { StageSends } from "./changes";
  import type { ReviewRead } from "./records";

  let { record, refused, onchange, onretry }: StageSends = $props();

  /** Read before the section draws (SettingsView reads it first): its fields stand once the hub has answered. */
  const review = $derived(record.review);
  const disabled = $derived(!record.hubReachable);
  /** The harness its runs take: its own, else Caw's. */
  const harness = $derived(
    review ? (review.harness ?? review.cawHarness) : null
  );
  const when = $derived(review ? choiceOf(review.cron) : null);
  /** The choices offered: the form's own, Custom only while the schedule is one. */
  const repeats = $derived(
    REPEATS.filter((one) => one !== "custom" || when?.repeat === "custom")
  );

  const set = (value: Partial<Omit<ReviewRead, "cawHarness">>) =>
    onchange({ key: "review", value });

  /** A new choice of when, written as its five values in the reader's zone. */
  function schedule(next: Partial<When>) {
    if (!when) {
      return;
    }
    const cron = expressionOf({ ...when, ...next });
    if (cron) {
      set({ cron, zone: readerZone() });
    }
  }
</script>

{#if review && harness}
  <div class="flex min-w-0 flex-col gap-space-4">
    <RowList label={words.on}>
      <SectionRow
        enabled={review.on}
        icon={IconStars}
        meta={words.onLine}
        name={words.on}
        ontoggle={(on) => set({ on })}
        toggling={disabled}
      >
        {#snippet below()}
          <RowFault
            again={() => onretry("review")}
            againLabel={settingsViewWords.retryChange}
            reason={refused.review}
          />
        {/snippet}
      </SectionRow>
    </RowList>
    <div class="grid min-w-0 gap-space-3 @sm:grid-cols-2">
      <Field id="review-model" label={words.model}>
        <ModelCombobox
          class="w-full"
          {harness}
          onchoose={(model) => set({ harness, model: model || null })}
          showDefault
          size="default"
          value={review.model ?? ""}
          width="capped"
        />
      </Field>
      <Field id="review-effort" label={words.effort}>
        <NativeSelect
          class="w-full"
          {disabled}
          id="review-effort"
          bind:value={
            () => review.effort ?? "",
            (next: string) =>
              set({
                effort: (EFFORT_LEVELS as readonly string[]).includes(next)
                  ? (next as EffortLevel)
                  : null,
              })
          }
        >
          <NativeSelectOption value="">{words.effortDefault}</NativeSelectOption
          >
          {#each EFFORT_LEVELS as level (level)}
            <NativeSelectOption value={level}>{level}</NativeSelectOption>
          {/each}
        </NativeSelect>
      </Field>
      {#if review.on && when}
        <Field id="review-repeat" label={routinesWords.whenLabel}>
          <NativeSelect
            class="w-full"
            {disabled}
            id="review-repeat"
            bind:value={
              () => when.repeat, (next: Repeat) => schedule({ repeat: next })
            }
          >
            {#each repeats as repeat (repeat)}
              <NativeSelectOption value={repeat}
                >{routinesWords.repeats[repeat]}</NativeSelectOption
              >
            {/each}
          </NativeSelect>
        </Field>
        {#if when.repeat === "week"}
          <Field id="review-day" label={routinesWords.dayLabel}>
            <NativeSelect
              class="w-full"
              {disabled}
              id="review-day"
              bind:value={
                () => String(when.day),
                (next: string) => schedule({ day: Number(next) })
              }
            >
              {#each WEEK_DAYS as day (day)}
                <NativeSelectOption value={String(day)}
                  >{routinesWords.dayNames[day]}</NativeSelectOption
                >
              {/each}
            </NativeSelect>
          </Field>
        {/if}
        {#if when.repeat !== "hour" && when.repeat !== "custom"}
          <Field id="review-time" label={routinesWords.timeLabel}>
            <Input
              {disabled}
              id="review-time"
              onchange={(event) =>
                schedule({ time: event.currentTarget.value })}
              step={60}
              type="time"
              value={when.time}
            />
          </Field>
        {/if}
      {/if}
    </div>
  </div>
{/if}
