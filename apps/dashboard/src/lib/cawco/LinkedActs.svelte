<script lang="ts">
  /**
   * A linked result's menu (core linked.ts), held by its chip
   * (ThingReference): each act led by its glyph, opening it where it lives
   * led by that place's mark (GitHub's, X's). An act that undoes, sends or
   * starts work asks first, and the menu itself becomes the question (the
   * kit's AskFirst, morphing in place and back on Cancel): what will
   * happen, naming the session that does it, then Cancel and the act.
   */
  import type { LinkedView } from "@cawco/core/linked";
  import { linkedWords } from "@cawco/core/words/linked";
  import ProviderLogo, {
    hasProviderLogo,
  } from "#lib/components/features/ProviderLogo.svelte";
  import { AskFirst } from "#lib/components/ui/ask-first/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import {
    ACT_GLYPHS,
    actLabel,
    type LinkedActions,
  } from "./linked-actions.svelte";

  let {
    view,
    actions,
  }: {
    view: LinkedView;
    /** Its acts, shared with its card (linked-actions.svelte.ts). */
    actions: LinkedActions;
  } = $props();

  /** Where it lives has a mark of its own: its Open wears it. */
  const placed = $derived(
    view.place && hasProviderLogo(view.place) ? view.place : null
  );
</script>

{#if view.acts.some((act) => act !== "open")}
  <DropdownMenu.Root
    bind:open={
      () => actions.open,
      (next) => {
        if (next) {
          actions.open = true;
        } else {
          actions.close();
        }
      }
    }
  >
    <DropdownMenu.Trigger
      aria-label={linkedWords.menu(view.title)}
      data-slot="acts"
      look="chip"
    >
      <IconChevronDown class="size-full" />
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="start" class="w-auto" min="regular">
      <AskFirst asker={actions.asker} ondone={() => actions.close()}>
        {#each view.acts as act (act)}
          {@const Glyph = ACT_GLYPHS[act]}
          <DropdownMenu.Item
            onSelect={(event) => {
              if (actions.pick(act)) {
                event.preventDefault();
              }
            }}
          >
            {#if act === "open" && placed}
              <ProviderLogo provider={placed} />
            {:else}
              <Glyph />
            {/if}
            <span>{actLabel(view, act)}</span>
          </DropdownMenu.Item>
        {/each}
      </AskFirst>
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}
