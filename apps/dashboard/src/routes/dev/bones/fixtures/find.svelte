<script lang="ts" module>
  import type { Row } from "#lib/cawco/find/find-rows.js";
  import type { Suggestion } from "#lib/cawco/suggestions/suggestion.js";

  /** 6 November 2026, 14:20 UTC: the fixture's clock. */
  const NOW = Date.UTC(2026, 10, 6, 14, 20);

  const SUGGESTIONS: Suggestion[] = [
    {
      glyph: "rocket",
      text: "What’s left before the site goes live?",
      reason: "Three tasks are open and the domain landed four days ago.",
    },
    {
      glyph: "search",
      text: "Review what landed this week",
      reason: "Two tasks landed on main since Monday.",
    },
  ];

  const row = (
    key: string,
    title: string,
    extra: Partial<Row> & Pick<Row, "glyph" | "meta" | "state">
  ): Row => ({
    at: NOW - 7 * 60_000,
    breathes: false,
    key,
    reason: null,
    secrets: [],
    spoken: title,
    title,
    titleParts: [{ matched: false, text: title }],
    ...extra,
  });

  /** Two rows alike, the second's key apart: a session found by its name. */
  const NAMED: Row[] = ["a", "b"].map((id) =>
    row(`conversation:${id}`, "Fix the sidebar's resize jank on phones", {
      glyph: { agent: "claude", state: "working" },
      project: "cockpit",
      meta: ["build-box"],
      state: { tone: "live", word: "Working" },
    })
  );

  /** Two rows alike, each with the moment that matched on a third line. */
  const SAID: Row[] = ["a", "b"].map((id) =>
    row(`said:${id}`, "Deploy the hub to build-box", {
      glyph: { agent: "claude", state: "idle" },
      project: "cockpit",
      meta: ["studio-mac"],
      state: { tone: "quiet", word: "Idle" },
      reason: {
        source: "you",
        parts: [
          { matched: false, text: "can you roll back the " },
          { matched: true, text: "migration" },
          { matched: false, text: " before the nightly run?" },
        ],
      },
    })
  );
</script>

<script lang="ts">
  import FindRow from "#lib/cawco/find/FindRow.svelte";
  import SuggestionsBox from "#lib/cawco/suggestions/SuggestionsBox.svelte";
  import SuggestionsView from "#lib/cawco/suggestions/SuggestionsView.svelte";
  import Piece from "../Piece.svelte";

  const nowhere = () => undefined;
</script>

{#snippet suggestions(
  look: "list" | "rows" | "chips" | "row",
  placement: "conversation" | "panel" | "composer"
)}
  <SuggestionsBox {look} {placement}>
    <SuggestionsView
      label="Things to ask Caw"
      {look}
      onpick={nowhere}
      {placement}
      suggestions={SUGGESTIONS}
    />
  </SuggestionsBox>
{/snippet}

{#snippet rows(list: Row[], phone: boolean)}
  <div class="@container/find-row find-rows">
    {#each list as one (one.key)}
      <FindRow
        id={`find-${one.key}`}
        {phone}
        now={NOW}
        onpick={nowhere}
        row={one}
      />
    {/each}
  </div>
{/snippet}

<Piece name="find-suggestions-list"
  >{@render suggestions("list", "conversation")}</Piece
>
<Piece name="find-suggestions-list-panel"
  >{@render suggestions("list", "panel")}</Piece
>
<Piece name="find-suggestions-rows"
  >{@render suggestions("rows", "conversation")}</Piece
>
<Piece name="find-suggestions-rows-panel"
  >{@render suggestions("rows", "panel")}</Piece
>
<Piece name="find-suggestions-rows-composer"
  >{@render suggestions("rows", "composer")}</Piece
>
<Piece name="find-suggestions-chips"
  >{@render suggestions("chips", "conversation")}</Piece
>
<Piece name="find-suggestions-row"
  >{@render suggestions("row", "composer")}</Piece
>
<Piece name="find-row">{@render rows(NAMED, false)}</Piece>
<Piece name="find-row-phone">{@render rows(NAMED, true)}</Piece>
<Piece name="find-row-reason">{@render rows(SAID, false)}</Piece>
<Piece name="find-row-reason-phone">{@render rows(SAID, true)}</Piece>
