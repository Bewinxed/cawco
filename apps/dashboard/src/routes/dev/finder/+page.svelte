<script lang="ts">
  /**
   * FINDER BENCH (dev only): the finder's components on the real hub.
   * Find itself stands in the shell, the glass's Jump card (FinderCard); the
   * @ field stands here until the composer takes it. On a desk, Find hangs
   * as the glass's card under a 44px bar, right-aligned, `c-find-w` wide, the
   * page live under it; on a phone it is a sheet with the field at its foot.
   * A composer at the page's foot holds the @ field.
   *
   * `window.__finder` holds what was opened, what was sent, and the state.
   */
  import { onMount } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import Finder from "#lib/cawco/find/Finder.svelte";
  import type { FindResult, WaitingItem } from "#lib/cawco/find/find-client.js";
  import {
    FinderState,
    type MachineAct,
    type Opening,
  } from "#lib/cawco/find/finder-state.svelte.js";
  import MentionField from "#lib/cawco/find/MentionField.svelte";
  import { buttonVariants } from "#lib/components/ui/button/index.js";
  import { dockShellVariants } from "#lib/components/ui/dock-shell/index.js";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";

  const narrow = new MediaQuery("(max-width: 640px)");
  const phone = $derived(narrow.current);

  const finder = new FinderState();
  let open = $state(false);
  let field = $state<HTMLInputElement | null>(null);
  let message = $state("");
  let mentionField = $state<ReturnType<typeof MentionField> | null>(null);
  let editor = $state<HTMLDivElement | null>(null);
  let opener: HTMLElement | null = null;

  const log: {
    opened: {
      kind: string;
      id: string;
      title: string;
      moment: string | null;
    }[];
    waiting: { kind: string; id: string }[];
    machine: { id: string; act: MachineAct }[];
    sent: string[];
  } = {
    opened: [],
    waiting: [],
    machine: [],
    sent: [],
  };

  function show() {
    opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    open = true;
    finder.open();
    queueMicrotask(() => field?.focus());
  }
  function hide() {
    open = false;
    finder.close();
    opener?.focus();
  }

  const opened = ({ result, moment }: Opening) => {
    log.opened.push({
      kind: result.kind,
      id: result.id,
      title: result.title,
      moment: moment?.docId ?? null,
    });
    hide();
  };
  const openedWaiting = (item: WaitingItem) => {
    log.waiting.push({ kind: item.kind, id: item.id });
    hide();
  };
  const machine = (result: FindResult, act: MachineAct) => {
    log.machine.push({ id: result.id, act });
    hide();
  };
  const send = (text: string) => {
    if (!text.trim()) {
      return;
    }
    log.sent.push(text);
    mentionField?.reset();
  };

  onMount(() => {
    Object.assign(window, { __finder: { log, finder, show, hide } });
    const keys = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) {
          hide();
        } else {
          show();
        }
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });

  /** The card's step on the surface ladder (ui/elevated). */
  const floatLevel = above("float");
</script>

<div
  class="relative flex h-dvh flex-col bg-bg type-body text-tx"
  data-phone={phone || undefined}
>
  {#if !phone}
    <header
      class="flex h-control-lg flex-none items-center justify-between border-b border-b-ui bg-bg ps-space-6 pe-space-1"
    >
      <span data-slot="title" class="type-label text-tx-2">Finder bench</span>
      <button
        class="select-none inline-flex h-control-md items-center gap-space-2 rounded-sm border-none border-current bg-transparent px-space-3 type-label text-tx-2"
        data-jump
        onclick={() => (open ? hide() : show())}
        type="button"
      >
        Jump <kbd class="type-meta">⌘K</kbd>
      </button>
    </header>
  {/if}

  <main class="flex min-h-0 flex-1 flex-col">
    <ol
      class="m-0 flex-1 list-none overflow-y-auto px-space-6 pt-space-4 pb-0"
      aria-label="Sent"
    >
      {#each log.sent as text, i (i)}
        <li class="py-space-2 type-code whitespace-pre-wrap">{text}</li>
      {/each}
    </ol>
    <!-- Docked as a conversation's composer is (Composer `group/dock`): 14px
         above the page's foot plus the safe area, at most 720px wide and
         centred, and full width with 11px margins under 900px. -->
    <div
      data-slot="composer"
      class={dockShellVariants({
        class:
          "relative mx-auto mb-(--dock-foot) flex w-(--composer-w) flex-none items-end gap-space-2 py-space-2 pr-space-2 pl-space-3 max-desk:mx-space-3 max-desk:w-auto",
      })}
      data-composer
      data-safe-bottom
      style:--dock-foot="calc(var(--spacing-space-4) + var(--safe-bottom))"
    >
      <MentionField
        bind:this={mentionField}
        bind:editor
        bind:value={message}
        class="min-w-0 flex-1"
        onsubmit={send}
        {phone}
      />
      <div data-slot="controls" class="flex gap-space-1">
        <button
          class={buttonVariants({ variant: "outline", class: "type-label" })}
          type="button">Attach</button
        >
        <button
          data-slot="send"
          class="select-none h-control-md rounded-xs border-none border-current bg-accent px-space-3 type-label text-on-accent"
          data-send
          onclick={() => send(message)}
          type="button">Send</button
        >
      </div>
    </div>
    {#if phone}
      <button
        class="select-none absolute top-space-3 end-space-3 inline-flex h-control-md items-center gap-space-2 rounded-sm border-none border-current bg-transparent px-space-3 type-label text-tx-2"
        data-jump
        onclick={() => show()}
        type="button">Jump</button
      >
    {/if}
  </main>

  {#if open}
    {#if phone}
      <!-- A phone: a sheet from the glass, the field at its foot over the keyboard. -->
      <div
        data-slot="sheet"
        class="fixed inset-0 z-(--layer-float) flex flex-col bg-bg pt-space-2"
        data-finder-card
      >
        <div
          class="mx-auto mb-space-2 h-space-1 w-space-8 flex-none rounded-pill bg-ui-2"
          aria-hidden="true"
        ></div>
        <Finder
          bind:field
          class="flex-1"
          {finder}
          onclose={hide}
          onmachine={machine}
          onopen={opened}
          onopenwaiting={openedWaiting}
          phone
        />
      </div>
    {:else}
      <!-- The glass's card, as it hangs: right-aligned under the bar, the page live under it. -->
      <div
        data-slot="finder-page-card"
        data-level={floatLevel}
        class={elevatedVariants({
          look: "float",
          flush: true,
          class:
            "absolute end-0 top-control-lg z-(--layer-float) flex max-h-(--card-max-h) w-130 flex-col rounded-b-lg",
        })}
        data-finder-card
        role="dialog"
        aria-label="Jump"
        aria-modal="false"
        style:--card-max-h={"calc(100dvh - var(--spacing-control-lg) - var(--spacing-space-6))"}
      >
        <Finder
          bind:field
          {finder}
          onclose={hide}
          onmachine={machine}
          onopen={opened}
          onopenwaiting={openedWaiting}
        />
      </div>
    {/if}
  {/if}
</div>
