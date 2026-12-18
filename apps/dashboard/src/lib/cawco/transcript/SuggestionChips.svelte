<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { LET_GO } from "@cawco/core/let-go";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { fade } from "svelte/transition";
  import transcriptSuggestionChipsBones from "#lib/components/ui/skeleton/bones/transcript-suggestion-chips.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
  import {
    askSuggestions,
    SUGGEST_PAUSE_MS,
    type SuggestCandidate,
    suggestionLine,
  } from "../suggest.svelte";
  import SuggestionChipRow from "./SuggestionChipRow.svelte";

  /**
   * The row of suggested skills and MCP servers above the composer's input.
   *
   * Asks Jev once the operator stops typing, about the whole prompt,
   * and shows what it would need as chips, most likely first, each tinted by
   * how likely. A chip click (or Tab, from the composer) adds one plain
   * sentence to the prompt; nothing about the session's tools changes.
   */
  let {
    text,
    candidates,
    oninsert,
  }: {
    /** The composer's current draft. */
    text: string;
    candidates: SuggestCandidate[];
    oninsert: (line: string) => void;
  } = $props();

  const MIN_CHARS = 12;
  /** The shimmer waits this long, so a fast answer never flashes it. */
  const SHIMMER_AFTER_MS = 150;

  let ranked = $state<{ id: string; noul: number }[]>([]);
  let slow = $state(false);
  let asked = "";
  let controller: AbortController | undefined;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let shimmer: ReturnType<typeof setTimeout> | undefined;

  const byId = $derived(new Map(candidates.map((c) => [c.id, c])));
  /**
   * What to show, in the hub's order (highest noul first): ranked, still a
   * candidate, and not already named in the draft. With nothing ranked the
   * candidates are not read at all: the conversation builds them on first
   * read (SessionPane), and a row with no answer has no use for them.
   */
  const shown = $derived(
    ranked.length === 0
      ? []
      : ranked
          .map((entry) => ({
            candidate: byId.get(entry.id),
            noul: entry.noul,
          }))
          .filter(
            (entry): entry is { candidate: SuggestCandidate; noul: number } =>
              entry.candidate !== undefined &&
              !text.toLowerCase().includes(entry.candidate.name.toLowerCase())
          )
  );

  /** What a screen reader hears when a chip is added. */
  let announced = $state("");

  function settle() {
    controller?.abort(LET_GO);
    clearTimeout(quiet);
    clearTimeout(shimmer);
    slow = false;
  }

  async function ask(draft: string) {
    asked = draft;
    controller = new AbortController();
    const { signal } = controller;
    shimmer = setTimeout(() => {
      slow = true;
    }, SHIMMER_AFTER_MS);
    try {
      const answer = await askSuggestions({ text: draft, candidates }, signal);
      // A reply to words that are no longer in the composer is not an answer.
      if (text.trim() === draft) {
        ranked = answer;
      }
    } catch {
      // Suggestions are optional, so a failed ask is quiet: no chips, and
      // no line. The hub logs why; what the person can fix (a provider's
      // credit or key) Configure › Models says once, under Jev.
      if (!signal.aborted && text.trim() === draft) {
        ranked = [];
      }
    } finally {
      if (!signal.aborted) {
        clearTimeout(shimmer);
        slow = false;
      }
    }
  }

  $effect(() => {
    const draft = text.trim();
    settle();
    if (draft === "") {
      ranked = [];
      asked = "";
      return;
    }
    if (
      draft.length < MIN_CHARS ||
      draft === asked ||
      untrack(() => candidates.length) === 0
    ) {
      return;
    }
    quiet = setTimeout(() => {
      detach(ask(draft), "ask");
    }, SUGGEST_PAUSE_MS);
  });

  $effect(() => settle);

  function choose(candidate: SuggestCandidate) {
    ranked = ranked.filter((entry) => entry.id !== candidate.id);
    oninsert(suggestionLine(candidate));
    announced = `Added ${candidate.name}`;
  }

  /**
   * The composer's Tab and Shift+Tab: add the most likely chip still shown, or
   * every shown chip in order, one sentence each, then clear the row. False
   * when no chip is shown, so the key keeps its own meaning.
   */
  export function take(which: "first" | "all"): boolean {
    if (shown.length === 0) {
      return false;
    }
    if (which === "first") {
      choose(shown[0].candidate);
      return true;
    }
    const taken = shown.map((entry) => entry.candidate);
    ranked = [];
    for (const candidate of taken) {
      oninsert(suggestionLine(candidate));
    }
    announced = `Added ${taken.map((candidate) => candidate.name).join(", ")}`;
    return true;
  }
</script>

<!-- Out of flow, standing on the composer's top edge, one line tall whatever
     it holds (app.css `--suggest-room`, the row and the step under it): a
     layer over the transcript's foot, which keeps no room for it, so chips
     coming, going or changing never move the transcript (the composer's
     surface brief, The Composer Layer Rule). Past its width the line
     scrolls sideways. The row takes no pointer of its own; what is in it
     does. -->
<!-- Chips stand bare over the transcript, so a row with anything in it
     lifts off the page on the transcript's own field: a gradient in sRGB,
     which the theme's gradient utilities (oklab) would repaint. -->
<div
  data-slot="suggest"
  data-filled={shown.length > 0 || slow || undefined}
  style:--suggest-lift={"linear-gradient(to top, var(--ground) 55%, var(--ground-clear))"}
  class="absolute inset-x-0 bottom-full mb-items flex flex-col justify-end h-14 pt-groups pointer-events-none data-filled:bg-(image:--suggest-lift)"
>
  <!-- Drawn only with something in it: chips, or the shimmer of an answer
       on its way; laid out whether it is drawn or not. -->
  {#if shown.length > 0 || slow}
    <fieldset
      data-slot="track"
      style:--hit-gap-x="var(--spacing-items)"
      style:--hit-gap-y="var(--spacing-items)"
      class="relative min-w-0 m-0 flex flex-nowrap items-center gap-items px-inside pt-inside fold-room-inside overflow-x-auto overscroll-x-contain no-scrollbar"
      out:fade={{ duration: dur("--duration-fast"), easing: easeOut }}
    >
      <legend class="sr-only flex-none pointer-events-auto"
        >Suggested skills, tools and MCP servers</legend
      >
      <!-- While an ask is slow, the chips' own shape holds their place. -->
      <SkeletonOf
        label={waitWords.suggestions}
        bones={transcriptSuggestionChipsBones}
        place="transcript:suggestion-chips"
        loading={slow && shown.length === 0}
      >
        <SuggestionChipRow chips={shown} onchoose={choose} />
      </SkeletonOf>
    </fieldset>
  {/if}
  <p aria-live="polite" class="sr-only">{announced}</p>
</div>
