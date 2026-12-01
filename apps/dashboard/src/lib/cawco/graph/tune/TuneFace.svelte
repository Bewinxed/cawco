<script lang="ts">
  /**
   * Tune on the Controls face, Scope first (the pitch's picked shape): the
   * chosen element at the face's head with This line or Every use (a newly
   * chosen element starts on This line), and the page outlines what that
   * moves at once; the values stand under it as an inspector, a value the
   * scope can't write sunk with its reason; the foot counts every change
   * waiting on any element and keeps them all. Before a click, the face
   * says what a click does; a click that chose nothing says why.
   */
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { IconWarningTriangle } from "#lib/icons.js";
  import TuneFoot from "./TuneFoot.svelte";
  import TuneInspector from "./TuneInspector.svelte";
  import TuneScope from "./TuneScope.svelte";
  import type { TuneSession } from "./tune-session.svelte";

  let { session }: { session: TuneSession } = $props();
  const element = $derived(session.element);
</script>

<div
  class="flex min-h-0 min-w-0 flex-1 flex-col gap-space-4"
  data-slot="tune-face"
>
  {#if session.refusal}
    <p
      class="mark-line m-0 flex min-w-0 items-start gap-space-2 rounded-sm bg-status-attn-bg px-space-2 py-space-2 type-meta text-status-attn-ink text-pretty"
      role="status"
    >
      <IconWarningTriangle class="size-icon-sm flex-none" data-box />
      <span class="min-w-0 wrap-anywhere">{session.refusal}</span>
    </p>
  {/if}
  {#if element}
    <header class="flex min-w-0 flex-col gap-space-3">
      <h3
        class="m-0 min-w-0 truncate type-label text-ink-strong"
        title={element.selection.at}
      >
        {element.selection.name}
      </h3>
      <TuneScope
        every={session.reachOf("every")}
        line={session.reachOf("line")}
        moves={element.scope}
        onscope={(next) => session.setScope(next)}
      />
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <TuneInspector {session} />
    </div>
  {:else if !session.refusal}
    <p class="m-0 py-space-5 text-center type-body text-ink-muted">
      {tuneFaceWords.empty}
    </p>
  {/if}
  <TuneFoot
    covers={session.covers}
    keeping={session.keeping}
    onkeep={() => session.keep()}
    onresetall={() => session.resetAll()}
    pending={session.pending}
    status={session.status}
    writable={session.writable}
  />
</div>
