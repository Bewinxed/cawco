<script lang="ts" module>
  import type { LinkedAct, LinkedView } from "@cawco/core/linked";
  import { linkedWords } from "@cawco/core/words/linked";

  /** An act's words in the menu. */
  export function actLabel(view: LinkedView, act: LinkedAct): string {
    const words = linkedWords.act;
    switch (act) {
      case "open":
        return words.open(view.forge ? linkedWords.forge(view.forge) : null);
      case "pull":
        return words.pull(view.forge);
      case "copy":
      case "revert":
      case "checkout":
      case "merge":
      case "changes":
      case "undo":
      case "rollback":
        return words[act];
      default:
        unhandled("linked act", act);
    }
  }
</script>

<script lang="ts">
  /**
   * A linked result's acts (core linked.ts), the menu its chip holds
   * (ThingReference): opening it where it lives, copying a commit's hash,
   * its pull request, and the acts that undo, send or start work. Those ask
   * first, in place of the menu, beside the chip: what will happen, naming
   * the session that does it, with Cancel and the act. Then the act goes to
   * that session, the one that made the thing, as the person's own words,
   * and the chip says it went (`onsent`).
   */
  import { type AskedAct, asksFirst } from "@cawco/core/linked";
  import { markdownLink } from "@cawco/core/references";
  import { unhandled } from "@cawco/core/unhandled";
  import { commonWords } from "@cawco/core/words/common";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { copyRefused, copyToClipboard } from "#lib/platform/copy.js";
  import { sessionTitle } from "./session-names.svelte";
  import { boardStore } from "./stores/board.svelte";
  import { submitCommand } from "./stores/commands.svelte";

  let {
    view,
    maker,
    open = $bindable(false),
    onsaid,
  }: {
    view: LinkedView;
    /** The session that made it: an act that starts work goes there. */
    maker: string;
    /** Whether the menu stands open. */
    open?: boolean;
    /** What became of an act, said beside the chip; null takes it away. */
    onsaid: (said: { words: string; failed: boolean } | null) => void;
  } = $props();

  /** The menu's acts, the press's own first. */
  const acts = $derived(view.acts);
  /** The act asking first in place of the menu; null: the menu. */
  let asking = $state<AskedAct | null>(null);
  const makerName = $derived(sessionTitle(maker) ?? commonWords.itsSession);

  $effect(() => {
    if (!open) {
      asking = null;
    }
  });

  /** An act that leaves for a page of the thing's place. */
  const away = (url: string | null): void => {
    if (url) {
      window.open(url, "_blank", "noopener");
    }
  };

  async function copy(): Promise<void> {
    if (!view.sha) {
      return;
    }
    const copied = await copyToClipboard(linkedWords.act.copy, view.sha);
    onsaid(
      copied ? null : { words: copyRefused(linkedWords.act.copy), failed: true }
    );
  }

  /** An act that starts work, sent to the session that made the thing as the person's words. */
  function send(act: AskedAct): void {
    const machineId = boardStore.instanceIndex.byId.get(maker)?.machineId;
    if (!machineId) {
      onsaid({ words: linkedWords.notSent(linkedWords.noMaker), failed: true });
      return;
    }
    submitCommand(maker, machineId, {
      kind: "send",
      intent: {
        text: linkedWords.told[act](markdownLink(view.title, view.href)),
      },
    });
    onsaid({ words: linkedWords.sent(makerName), failed: false });
  }

  function pick(act: LinkedAct, event: Event): void {
    if (asksFirst(act)) {
      // The menu stays, turned to the question.
      event.preventDefault();
      asking = act;
      return;
    }
    switch (act) {
      case "copy":
        copy();
        return;
      case "pull":
        away(view.pullUrl);
        return;
      case "changes":
        away(view.reviewUrl);
        return;
      case "open":
        away(view.url);
        return;
      default:
        unhandled("linked act", act);
    }
  }

  /** What the asked act does, naming who does it. */
  const asked = $derived(asking ? linkedWords.ask[asking](makerName) : "");
</script>

{#if acts.some((act) => act !== "open")}
  <DropdownMenu.Root bind:open>
    <DropdownMenu.Trigger
      aria-label={linkedWords.menu(view.title)}
      look="chip"
      data-slot="acts"
    >
      <IconChevronDown class="size-full" />
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="start" class="w-auto" min="regular">
      {#if asking}
        <div
          class="flex max-w-80 flex-col gap-space-2 p-space-2"
          data-slot="ask"
        >
          <p class="m-0 type-label text-tx text-pretty">
            {linkedWords.ask.question(actLabel(view, asking), view.title)}
          </p>
          <p class="m-0 type-body text-tx-2 text-pretty">{asked}</p>
          <div class="flex justify-end gap-space-2">
            <Button
              label={linkedWords.ask.cancel}
              onclick={() => {
                asking = null;
              }}
              size="sm"
              variant="neutral"
            />
            <Button
              label={actLabel(view, asking)}
              onclick={() => {
                if (asking) {
                  send(asking);
                }
                open = false;
              }}
              size="sm"
              variant="primary"
            />
          </div>
        </div>
      {:else}
        {#each acts as act (act)}
          <DropdownMenu.Item onSelect={(event) => pick(act, event)}>
            <span>{actLabel(view, act)}</span>
          </DropdownMenu.Item>
        {/each}
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}
