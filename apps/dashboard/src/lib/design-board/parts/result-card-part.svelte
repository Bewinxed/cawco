<script lang="ts" module>
  import { seedParts } from "./fleet";
  import { answerResults } from "./result-fixtures";

  // The parts' fleet and what each card's work made, once a page.
  seedParts();
  answerResults();
</script>

<script lang="ts">
  /**
   * A linked result's card (LinkedCard), the chip's peek, drawn alone as it
   * stands under its chip, light beside dark: a commit on main (its author,
   * when, its state and its change file by file), a pull request (its
   * number, its checks and reviewers), a post sent on X, a deploy that
   * failed. Each with its acts, the chip's menu's own.
   */
  import type { LinkedView } from "@cawco/core/linked";
  import LinkedCard from "#lib/cawco/LinkedCard.svelte";
  import { LinkedActions } from "#lib/cawco/linked-actions.svelte.js";
  import { markLook } from "#lib/cawco/reference-looks.js";
  import { DELEGATES } from "./fleet";
  import { linkedOf, type RESULT_ITEMS } from "./result-fixtures";
  import SchemePair from "./SchemePair.svelte";

  let {
    card,
    kind,
  }: {
    /** Which work's result. */
    card: keyof typeof RESULT_ITEMS;
    /** Which of the things it made. */
    kind: LinkedView["kind"];
  } = $props();

  const view = $derived(linkedOf(card, kind));
  const actions = new LinkedActions(
    () => view ?? FALLBACK,
    () => DELEGATES.done
  );
  /** Never drawn: the actions read a view only once one stands. */
  const FALLBACK: LinkedView = {
    acts: [],
    at: null,
    author: null,
    base: null,
    checks: null,
    files: [],
    forge: null,
    href: "",
    kind: "commit",
    place: null,
    problem: null,
    pullUrl: null,
    ref: null,
    reviewUrl: null,
    reviewers: [],
    sha: null,
    state: null,
    stateName: null,
    tag: null,
    title: "",
    url: null,
  };
</script>

<SchemePair>
  {#snippet children()}
    <div class="flex min-w-0 p-space-4">
      {#if view}
        <LinkedCard
          {actions}
          glyph={markLook({
            of: view.kind === "commit" ? "commit" : "change-request",
          }).glyph}
          {view}
        />
      {/if}
    </div>
  {/snippet}
</SchemePair>
