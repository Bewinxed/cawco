<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import type { PermissionMode } from "@cawco/core/harness/modes";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { iconTileVariants } from "#lib/components/ui/icon-tile/index.js";
  /**
   * Permission-mode rows (§1.8, §2.11): sliding fill + mounted check. Every
   * pick of Full Send is asked first, under the rows (AskHere, The Open Page
   * Rule), saying what it allows beyond Bypass and what still stops; only
   * its own button applies it. The rows stay live beside it: another pick
   * there puts the question away. A Full Send restarting a running session
   * says its restart, and a refusal, in that session's feedback line, as
   * any pick does.
   */
  import { IconSuccess as Check } from "#lib/icons.js";
  import { staggered } from "#lib/platform/motion/curves.svelte.js";
  import { cn } from "#lib/utils.js";
  import AskHere from "../AskHere.svelte";
  import { Asker, type AskHereRequest } from "../ask-here.svelte";
  import { fullSendCopy } from "../permission-modes";
  import { permissionLook } from "./permission-look";

  let {
    modes,
    value,
    onchange,
    harness,
    restarts = false,
    embedded = false,
  }: {
    modes: { value: PermissionMode; disabled: boolean; reason?: string }[];
    value: PermissionMode | null;
    onchange: (mode: PermissionMode) => unknown;
    /** The harness the modes are described for. */
    harness: HarnessKind | undefined;
    /** Switching into Full Send restarts a running session in place. */
    restarts?: boolean;
    embedded?: boolean;
  } = $props();
  const uid = $props.id();
  const rows = $derived(
    modes.map((mode) => ({ ...mode, ...permissionLook(mode.value, harness) }))
  );
  const asks = new Asker<AskHereRequest>();
  function pick(mode: PermissionMode) {
    if (mode !== "fullSend" || value === "fullSend") {
      asks.dismiss();
      onchange(mode);
      return;
    }
    // Offered only where it has words (permission-modes.ts): never unread.
    const copy = fullSendCopy(harness);
    if (!copy) {
      return;
    }
    detach(
      asks.ask({
        at: "fullSend",
        title: spawnWords.switchToFullSendTitle,
        body: restarts ? [...copy.confirm, copy.restarts] : [...copy.confirm],
        confirmLabel: spawnWords.switchToFullSend,
        pendingLabel: spawnWords.switching,
        grant: true,
        // The yes is what this asks for: the change then says how it goes
        // where every pick's does (a running session's feedback line under
        // its chips), and the picker closes on it.
        run: () => {
          onchange("fullSend");
          return Promise.resolve();
        },
      }),
      "ask"
    );
  }
  const index = $derived(
    Math.max(
      0,
      rows.findIndex((row) => row.value === value)
    )
  );

  /** Its step on the surface ladder (ui/elevated). */
  const ownLevel = rise("panel");
</script>

<!-- Its rows' corners are concentric with what holds them (The Concentric
     Rule): on its own it is a field, its 10px less its edge and pad,
     `radius-xs`; embedded it is no surface at all, and its rows stand at the
     glide popover's inset, `glide-row-r`. -->
<div
  data-level={embedded ? undefined : ownLevel}
  class={embedded
    ? cn("relative", ["group grid gap-space-1", !embedded && "p-space-1"])
    : elevatedVariants({
        look: "inset",
        class: cn(["group grid gap-space-1", !embedded && "p-space-1"]),
      })}
  data-slot="perms"
  aria-label={spawnWords.permissionModes}
  data-embedded={embedded || undefined}
  role="radiogroup"
  tabindex={-1}
  {@attach highlight({ rows: "[data-fh]" })}
>
  <span
    data-slot="fill"
    aria-hidden="true"
    class="pointer-events-none absolute inset-x-space-1 top-space-1 h-control-lg translate-y-(--fill-y) rounded-xs bg-ui group-data-embedded:rounded-xs opacity-0 group-data-embedded:inset-x-0 group-data-embedded:top-0 data-shown:opacity-100 motion-safe:transition-[translate] motion-safe:duration-(--duration-base) motion-safe:ease-in-out"
    data-shown={rows.some((row) => row.value === value) || undefined}
    style:--fill-y={`calc(${index} * (var(--spacing-control-lg) + var(--spacing-space-1)))`}
  ></span>
  {#each rows as row, i (row.value)}
    {@const Icon = row.icon}
    {@const on = row.value === value}
    <!-- biome-ignore lint/a11y/useSemanticElements: the permission rows are designed tiles with a sliding fill; a native radio cannot render them -->
    <button
      data-slot="row"
      aria-checked={on}
      aria-describedby={row.reason
        ? `${uid}-perm-${row.value}-reason`
        : undefined}
      class="ns-in press-tint transition-control relative flex select-none h-control-lg w-full items-center gap-space-3 rounded-xs border group-data-embedded:rounded-xs border-transparent bg-transparent px-space-2 py-space-2 text-start text-tx aria-checked:text-accent disabled:cursor-not-allowed disabled:opacity-50"
      data-fh="1"
      data-perm={row.value}
      disabled={row.disabled}
      onclick={() => pick(row.value)}
      role="radio"
      style:--delay={staggered(i)}
      type="button"
    >
      <span data-slot="tile" class={iconTileVariants()} style:color={row.hue}
        ><Icon class="size-icon-md" /></span
      >
      <span data-slot="text" class="min-w-0 flex-1">
        <span data-slot="name" class="type-label block">{row.name}</span>
        <span
          class="type-meta block truncate text-tx-2 in-aria-checked:text-accent"
          >{row.desc}</span
        >
      </span>
      <!-- Every row keeps the check's slot, so the rows share one width
           whichever mode is chosen. -->
      <span aria-hidden="true" class="grid size-icon-md flex-none">
        {#if on}
          <Check class="ns-check size-icon-md text-accent" />
        {/if}
      </span>
      {#if row.reason}
        <span class="sr-only" id={`${uid}-perm-${row.value}-reason`}
          >{row.reason}</span
        >
      {/if}
    </button>
  {/each}
</div>
<!-- Full Send's question, under the rows: they place their fill by index,
     so it stands after them, not between. It takes the width the rows set
     and never sets one (inline-size containment): in a popover drawn at its
     content's width (glide-popover, the permission rows' `w-max`), its
     paragraphs' unwrapped length would otherwise stretch the surface across
     the window. -->
<AskHere asker={asks} at="fullSend" class="contain-inline-size" />
