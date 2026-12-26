<script lang="ts">
  /**
   * A row unfolded in place (→, or ⌄ on a phone): what tells it apart from a
   * sibling with the same title before he commits. Purpose, the last report,
   * up to three moments where the words were said (each one opens the
   * session at that line), and its delegates. Each moment is an option of
   * the finder's listbox, so ↑↓ walk into it and ↵ opens there.
   */
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { hiddenAt } from "./FindRow.svelte";
  import type { FindMoment, MomentAuthor } from "./find-client";
  import { age, momentParts, ownParts } from "./find-rows";
  import type { Spoken } from "./finder-state.svelte";
  import { said } from "./said";

  let {
    id,
    result,
    moments,
    now,
    idOf,
    activeKey,
    keyOf,
    momentsState,
    phone = false,
    shown,
    onopen,
    onretry,
    onsecret,
  }: {
    /** The row names it as its description: `${rowId}-peek`. */
    id: string;
    result: Spoken;
    moments: FindMoment[];
    now: number;
    /** The DOM id of a stop, for the field's active descendant. */
    idOf: (key: string) => string;
    activeKey: string | null;
    keyOf: (i: number) => string;
    /** Whether its machine has been asked for these words yet, or failed to answer. */
    momentsState:
      | { state: "ok" }
      | { state: "asking"; machine: string }
      | { state: "missing"; machine: string };
    phone?: boolean;
    /** The secrets the person showed, by key; the rest are dots. */
    shown: ReadonlySet<string>;
    onopen: (moment: FindMoment) => void;
    onretry: () => void;
    /** A press on a hidden secret: show it, rather than opening there. */
    onsecret: (key: string) => void;
  } = $props();

  const AUTHOR: Record<MomentAuthor, string> = {
    owner: "you",
    agent: "agent",
    report: "report",
    injected: "injected",
  };

  const conversation = $derived(result.kind === "conversation" ? result : null);
  const owner = $derived(`${result.kind}:${result.id}`);
</script>

<div
  data-slot="peek"
  {id}
  class="group/peek grid grid-cols-(--peek-cols) gap-x-items gap-y-inside ms-icon-row-text mt-0 mb-items py-inside pe-0 ps-inset border-s border-s-ui-2 type-meta leading-icon-20 data-phone:type-label data-phone:font-normal data-phone:leading-row-compact"
  data-phone={phone || undefined}
  style:--peek-cols="max-content minmax(0, 1fr)"
>
  {#if conversation?.purpose}
    <span data-slot="find-peek-label" class="text-tx-2">purpose</span>
    <span
      data-slot="value"
      class="min-w-0 text-tx"
      {@attach said(
        ownParts(conversation, "purpose", conversation.purpose),
        shown
      )}
    ></span>
  {/if}
  {#if conversation?.parent}
    <span data-slot="find-peek-label" class="text-tx-2">started by</span>
    <span data-slot="value" class="min-w-0 text-tx"
      >{conversation.parent.title}</span
    >
  {/if}
  {#if conversation?.lastReport}
    <span data-slot="find-peek-label" class="text-tx-2">last</span>
    <span data-slot="value" class="min-w-0 text-tx"
      ><span
        {@attach said(
          ownParts(conversation, "report", conversation.lastReport.headline),
          shown,
          { before: "report “", after: "”" }
        )}
      ></span><span data-slot="num" class="ms-items num"
        >{age(conversation.lastReport.at, now)}</span
      ></span
    >
  {/if}
  {#if moments.length > 0}
    <span data-slot="find-peek-label" class="text-tx-2">said</span>
    <span class="grid min-w-0" role="presentation">
      {#each moments as moment, i (moment.docId)}
        {const key = $derived(keyOf(i))}
        <button
          id={idOf(key)}
          class="group/moment relative flex select-none items-center gap-items w-moment-w min-w-0 -mx-inside px-inside rounded-xs text-start text-tx cursor-default row-fill press-tint group-data-phone/peek:min-h-control-lg"
          aria-selected={activeKey === key}
          data-active={activeKey === key ? "" : undefined}
          data-find-row
          data-row-lit={activeKey === key}
          onclick={(event) => {
            const secret = hiddenAt(event);
            if (secret) {
              onsecret(secret);
              return;
            }
            onopen(moment);
          }}
          role="option"
          tabindex="-1"
          type="button"
        >
          <span
            class="flex-1 min-w-0 overflow-clip text-ellipsis whitespace-nowrap group-data-phone/peek:whitespace-normal group-data-phone/peek:line-clamp-2 group-data-phone/peek:line-clamp-std-2 group-data-phone/peek:overflow-clip"
            {@attach said(momentParts(owner, moment), shown, {
              before: "“",
              after: "”",
            })}
            ><span class="me-items"
              >{AUTHOR[moment.author]}{#if moment.at !== null}<span
                  data-slot="num"
                  class="ms-items num">{age(moment.at, now)}</span
                >{/if}</span
            ></span
          >
          <span
            data-slot="enter"
            class="text-tx-2 opacity-0 group-data-active/moment:opacity-100 group-data-phone/peek:opacity-100"
            aria-hidden="true">↵</span
          >
        </button>
      {/each}
    </span>
  {:else if momentsState.state === "asking"}
    <span data-slot="find-peek-label" class="text-tx-2">said</span>
    <span
      data-slot="value"
      class="mark-line flex min-w-0 items-start gap-items text-tx-2"
      ><span class="mark-cell"><LiveDot /></span><span class="min-w-0"
        >Asking {momentsState.machine}…</span
      ></span
    >
  {:else if momentsState.state === "missing"}
    <span data-slot="find-peek-label" class="text-tx-2">said</span>
    <span data-slot="value" class="min-w-0 text-tx-2"
      >{momentsState.machine} didn't answer<TryAgain
        reads
        class="ms-items"
        pad="none"
        size="xs"
        variant="link"
        onclick={onretry}
        label="Retry"
      /></span
    >
  {/if}
  {#if conversation && conversation.children.count > 0}
    <span data-slot="find-peek-label" class="text-tx-2">delegates</span>
    <span data-slot="value" class="min-w-0 text-tx"
      ><span data-slot="num" class="num">{conversation.children.count}</span
      ></span
    >
  {/if}
  {#if !phone}
    <span data-slot="foot" class="col-span-full text-tx-2" aria-hidden="true"
      >↵ open<span class="ms-items">← fold</span></span
    >
  {/if}
</div>
