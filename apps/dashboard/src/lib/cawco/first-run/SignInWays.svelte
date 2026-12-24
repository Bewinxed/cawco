<script lang="ts">
  /**
   * Every account an agent signs in with: the sign-ins, then the keys, each
   * under its heading, searched where there are many (OpenCode and pi take some fifty
   * providers').
   */
  import { choiceKey } from "@cawco/core/accounts";
  import { accountsWords } from "@cawco/core/words/accounts";
  import { commonWords } from "@cawco/core/words/common";
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { conversationWords } from "@cawco/core/words/project-conversation";
  import { Button } from "#lib/components/ui/button/index.js";
  import { iconCardVariants } from "#lib/components/ui/icon-card/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import { choiceLabel } from "../accounts/model.svelte";
  import ProviderMark from "../accounts/ProviderMark.svelte";
  import type { Onboarding } from "./onboarding-flow.svelte";
  import { waysOf } from "./signing-in.svelte";

  let { flow }: { flow: Onboarding } = $props();

  /** The ways past which their list has a search over it: up to here, one look reads them. */
  const SEARCHED_FROM = 8;
  const words = accountsWords.setup;
  let query = $state("");
  const ways = $derived(flow.agent ? waysOf(flow.agent.kind) : []);
  /** The ways that fit, under Accounts' own two headings: one provider may take a sign-in and a key, and its name alone tells them apart nowhere. */
  const groups = $derived.by(() => {
    const asked = query.trim().toLowerCase();
    const fits = ways.filter((one) =>
      choiceLabel(one).toLowerCase().includes(asked)
    );
    return [
      {
        label: words.pickSignin,
        rows: fits.filter((one) => one.signin !== "api-key"),
      },
      {
        label: words.pickKeys,
        rows: fits.filter((one) => one.signin === "api-key"),
      },
    ].filter((group) => group.rows.length > 0);
  });
  const uid = $props.id();
</script>

<div class="flex min-h-0 max-w-136 flex-col gap-items">
  {#if flow.freeModel}
    <!-- Where the work goes is said before the press (words/project-conversation `freeGoesTo`). -->
    <button
      class={iconCardVariants({ class: "flex-none gap-inside" })}
      onclick={() => flow.useFree()}
      type="button"
    >
      <span class="type-label">{conversationWords.useFree}</span>
      <span class="text-pretty text-tx-2">{conversationWords.freeGoesTo}</span>
    </button>
  {/if}
  {#if ways.length > SEARCHED_FROM}
    <Input
      aria-label={words.search}
      autocomplete="off"
      placeholder={words.search}
      spellcheck="false"
      type="search"
      bind:value={query}
    />
  {/if}
  <div
    class="kit-edge-fade-block -mx-inset flex min-h-0 flex-col gap-groups overflow-y-auto fold-flat"
  >
    {#each groups as group, at (group.label)}
      <section aria-labelledby="{uid}-{at}">
        <h2 class="m-0 px-inset pb-items text-tx-2 type-label" id="{uid}-{at}">
          {group.label}
        </h2>
        <ul class="m-0 list-none p-0">
          {#each group.rows as way (choiceKey(way))}
            <li>
              <button
                class="row-fill press-tint mark-line grid min-h-control-lg w-full grid-cols-(--cols) items-center gap-items px-inset text-start focus-inset"
                onclick={() => flow.signInWith(way)}
                style:--cols={"var(--spacing-row-compact) minmax(0, 1fr) var(--spacing-icon-16)"}
                type="button"
              >
                <IconTile data-box
                  ><ProviderMark provider={way.provider} /></IconTile
                >
                <span class="min-w-0 truncate type-label text-tx"
                  >{choiceLabel(way)}</span
                >
                <span aria-hidden="true" class="flex text-tx-2" data-box
                  ><IconChevronRight class="size-icon-16" /></span
                >
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {:else}
      <p
        class="mark-line m-0 flex items-center gap-items px-inset py-items text-tx-2 type-meta"
      >
        {#if query.trim()}
          <span class="min-w-0 flex-1">{words.noMatch(query.trim())}</span>
          <Button
            label={commonWords.clearSearch}
            onclick={() => {
              query = "";
            }}
            size="sm"
            variant="neutral"
          />
        {:else}
          <!-- An agent just put there names its providers on its computer's next word. -->
          <Spinner aria-hidden="true" /><span
            >{firstRunWords.signIn.reading}</span
          >
        {/if}
      </p>
    {/each}
  </div>
</div>
