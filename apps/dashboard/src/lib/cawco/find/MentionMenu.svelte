<script lang="ts">
  /**
   * The @ menu (the composer's surface brief, Composer, "Slash and @ menu"):
   * the composer's one floating menu, drawn as its `/` menu is (Composer's
   * `data-slot="menu"`): the kit's floating surface (`floatingSurface`) at
   * the composer's float level, above the field and matched to its width,
   * its rows inset as a menu's (`p-space-1`), rising out of the field below
   * it on the kit's pop and going back down into it (`popOut`, side
   * `top`). Flat rows in one group. Its rows are the finder's rows, whole: a long
   * title clips on the desk only past the menu's width, and wraps on a phone.
   * It is placed by its host: the composer's own box, `position: relative`.
   *
   * States: candidates; a skeleton row once a wait outlasts the grace; "No
   * sessions for …" on its one row; "Can't reach the hub" on its one row.
   * The "@" and what follows stay plain text whatever it says.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { surfaceLevel } from "#lib/components/ui/elevated/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { dragToDismiss } from "#lib/platform/motion/drag.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { popOut } from "#lib/platform/motion/pop.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import FindRow from "./FindRow.svelte";
  import FindRowsBones from "./FindRowsBones.svelte";
  import type { FindResult } from "./find-client";
  import { rowOf } from "./find-rows";
  import { GRACE_MS } from "./finder-state.svelte";
  import type { Handled, MentionState } from "./mention.svelte";

  let {
    mention,
    id,
    phone = false,
    onpick,
    ondismiss,
  }: {
    mention: MentionState;
    /** The listbox's id; each row's is `${id}-${key}`. */
    id: string;
    phone?: boolean;
    onpick: (result: Handled) => void;
    ondismiss: () => void;
  } = $props();

  const keyOf = (r: FindResult) => `${r.kind}:${r.id}`;
  const activeKey = $derived(mention.active ? keyOf(mention.active) : null);

  let late = $state(false);
  const waiting = $derived(mention.answer.state === "asking");
  $effect(() => {
    if (!waiting) {
      late = false;
      return;
    }
    const t = setTimeout(() => {
      late = true;
    }, GRACE_MS);
    return () => clearTimeout(t);
  });

  /**
   * Its step on the surface ladder: the composer's float, which the
   * composer takes for its menus (Composer `rise`), so it stands where the
   * `/` menu stands. Risen again here, it stood two steps above that one,
   * lighter by night than the composer's other menu.
   */
  const floatLevel = surfaceLevel();
</script>

<!-- It leaves on the kit's pop, global: MentionField's `{#if}` opens and
     shuts it with a snippet render between the two, and a local transition
     plays only when its own block comes or goes. It comes in by the
     stylesheet's own `@starting-style`, on `data-state="open"`. -->
<!-- Focus never leaves the field: the menu swallows the mousedown that would
     blur it, so a picked row lands its chip where the words were typed. -->
<!-- biome-ignore lint/a11y/noStaticElementInteractions: the mousedown handler only keeps the focus in the field; the rows are its controls -->
<div
  data-slot="menu"
  data-level={floatLevel}
  class={floatingSurface({
    class:
      "group/menu absolute inset-x-0 bottom-(--menu-foot) z-2 overflow-hidden p-0 origin-bottom",
  })}
  data-phone={phone || undefined}
  data-side="top"
  data-state="open"
  style:--menu-foot="calc(100% + var(--spacing-space-2))"
  onmousedown={(event) => event.preventDefault()}
  role="presentation"
  out:popOut|global={{ side: "top" }}
  {@attach morph({ rows: true })}
  {@attach phone
    ? dragToDismiss({ edge: "bottom", dismiss: ondismiss })
    : undefined}
>
  <div
    {id}
    class="isolate flex flex-col p-space-1"
    aria-label="Name a session or machine"
    role="listbox"
    {@attach reflow()}
    {@attach highlight({ rows: "[data-find-row]", hovered: "[data-active]" })}
  >
    {#if mention.answer.state === "unreached"}
      <p
        class="m-0 px-space-3 py-space-2 type-label font-normal text-tx-2"
        data-flip
      >
        Can't reach the hub. Nothing can be named until it's back.
        <Button
          pad="none"
          size="xs"
          variant="link"
          onclick={() => mention.retry()}
          type="button">Retry</Button
        >
      </p>
    {:else if mention.answer.state === "refused"}
      <p
        class="m-0 px-space-3 py-space-2 type-label font-normal text-tx-2"
        data-flip
      >
        {mention.answer.detail}
      </p>
    {:else if mention.candidates.length > 0 || late}
      <!-- Past the grace with nothing to show, one row's bones, which hand
           their place to the rows the hub answers. -->
      <FindRowsBones
        count={mention.candidates.length}
        loading={mention.candidates.length === 0}
        {phone}
        place="find:mention"
        typical={1}
      >
        {#each mention.candidates as result (keyOf(result))}
          {@const key = keyOf(result)}
          <FindRow
            id={`${id}-${key}`}
            active={activeKey === key}
            now={mention.now}
            onhover={() => {
              mention.chosen = key;
            }}
            onpick={() => onpick(result)}
            {phone}
            row={rowOf(result, mention.now)}
          />
        {/each}
      </FindRowsBones>
    {:else if mention.current && mention.answer.state === "ok"}
      <p
        class="m-0 px-space-3 py-space-2 type-label font-normal text-tx-2"
        data-flip
      >
        No sessions for “{mention.words}”
      </p>
    {/if}
  </div>
</div>
