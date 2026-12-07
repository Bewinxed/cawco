<script lang="ts">
  /**
   * The channel choice: two cards side by side at every width, one selection
   * frame for the pair that moves between them, and Caw as a still picture
   * standing behind the chosen card and looking over its top edge.
   *
   * The group, its roving focus and the arrow keys are bits-ui's RadioGroup.
   * `chosen` is what the person picked; `current` is the channel the fleet
   * follows now, and only that card says so.
   */
  import type { BinaryUpdateChannels } from "@cawco/core/binary-updates";
  import { RadioGroup } from "bits-ui";
  import { blur, fade } from "svelte/transition";
  import lightNightly from "#lib/assets/caw/channel-nightly.png";
  import darkNightly from "#lib/assets/caw/channel-nightly-dark.png";
  import lightStable from "#lib/assets/caw/channel-stable.png";
  import darkStable from "#lib/assets/caw/channel-stable-dark.png";
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import {
    dur,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { theme } from "#lib/theme.svelte.js";
  import { displayVersion } from "./model";

  type Channel = "stable" | "nightly";

  let {
    chosen = $bindable(),
    current,
    channels,
  }: {
    chosen: Channel;
    current: Channel;
    channels: BinaryUpdateChannels | null;
  } = $props();

  const CARDS: {
    channel: Channel;
    description: string;
    name: string;
  }[] = [
    {
      channel: "stable",
      name: "Stable",
      description: "Tagged releases. Each one ran as a Nightly build first.",
    },
    {
      channel: "nightly",
      name: "Nightly",
      description: "Every build of main. The newest work, less tested.",
    },
  ];

  /**
   * Caw's head is the height the animated Caw's head has in a 160px box on
   * both cards. Measured with the head from its topmost pixel to the lowest
   * pixel of the beak: ready 129 of 512, stable 168 of 1024, nightly 272 of
   * 1024. Scale = (129 / 512) / (head / 1024), about the line of his box
   * that stands on the card's top edge (the box's `caw-peek-rise`).
   */
  const PICTURES = {
    stable: { light: lightStable, dark: darkStable, scale: 1.5357 },
    nightly: { light: lightNightly, dark: darkNightly, scale: 0.9485 },
  } as const;

  const dark = $derived(theme.resolved === "dark");
  const index = $derived(chosen === "stable" ? 0 : 1);
  /** Half a card plus half the gap: where the other card starts and ends. */
  const HALF = "calc(50% + var(--spacing-space-3) / 2)";

  const release = (channel: Channel) => channels?.channels[channel];
</script>

<!-- Room above the cards for Caw's box, so nothing overlaps the header. -->
<div
  class="pt-(--caw-peek-rise)"
  style:--caw-peek="calc(var(--spacing) * 40)"
  style:--caw-peek-rise="calc(var(--spacing) * 22.75)"
  style:--channel-card-max="calc(var(--spacing) * 70)"
  style:--cards-w={"min(100%, calc(var(--channel-card-max) * 2 + var(--spacing-space-3)))"}
  style:--cols="repeat(2, minmax(0, var(--channel-card-max)))"
>
  <RadioGroup.Root
    data-cards
    aria-label="Channel"
    class="relative grid w-(--cards-w) grid-cols-(--cols) gap-space-3"
    onValueChange={(next) => {
      chosen = CARDS.find((card) => card.channel === next)?.channel ?? chosen;
    }}
    orientation="horizontal"
    value={chosen}
  >
    {#if motionOk.current}
      <span
        data-slot="frame"
        aria-hidden="true"
        class={[
          "pointer-events-none absolute inset-y-0 z-1 rounded-sm bg-bg-2 edge-ink-accent motion-safe:dir-end:transition-frame-end-first motion-safe:dir-start:transition-frame-start-first",
          edgeVariants({ rise: "flat" }),
        ]}
        data-dir={index === 1 ? "end" : "start"}
        style:inset-inline-end={index === 0 ? HALF : "0"}
        style:inset-inline-start={index === 0 ? "0" : HALF}
      ></span>
    {:else}
      {#key chosen}
        <span
          data-slot="frame"
          aria-hidden="true"
          class={[
            "pointer-events-none absolute inset-y-0 z-1 rounded-sm bg-bg-2 edge-ink-accent",
            edgeVariants({ rise: "flat" }),
          ]}
          style:inset-inline-end={index === 0 ? HALF : "0"}
          style:inset-inline-start={index === 0 ? "0" : HALF}
          in:fade={{
            duration: dur("--duration-base"),
            delay: dur("--duration-base"),
            easing: easeOut,
          }}
          out:fade={{ duration: dur("--duration-base"), easing: easeOut }}
        ></span>
      {/key}
    {/if}

    {#each CARDS as card (card.channel)}
      {@const found = release(card.channel)}
      <RadioGroup.Item
        class={[
          "relative flex flex-col rounded-sm bg-transparent px-space-4 pt-space-6 pb-space-4 text-start text-tx type-meta transition-control hover:bg-ui focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent no-hover:active:bg-ui unhovered:active:bg-ui",
          edgeVariants({ rise: "flat" }),
        ]}
        value={card.channel}
      >
        <span data-slot="name" class="relative z-2 text-tx type-label"
          >{card.name}</span
        >
        <span class="relative z-2 mt-space-1 text-tx-2">{card.description}</span
        >
        <span class="relative z-2 mt-space-2 text-tx">
          {#if channels === null}
            Not known
          {:else if found}
            <code data-slot="num" class="type-code num"
              >{displayVersion(found.version)}</code
            >
          {:else}
            <span class="text-tx-2">No release yet</span>
          {/if}
        </span>
        {#if card.channel === current}
          <span
            class="relative z-2 mt-space-2 flex items-center gap-space-2 mark-line text-tx"
            in:blur={{
              duration: dur("--duration-slow"),
              easing: easeOut,
              amount: 2,
            }}
            out:blur={{
              duration: dur("--duration-base"),
              easing: easeOut,
              amount: 2,
            }}
          >
            <svg
              data-slot="check"
              aria-hidden="true"
              class="size-icon-16 flex-none self-center fill-none"
              stroke-linecap="round"
              stroke-linejoin="round"
              viewBox="0 0 20 20"
            >
              <circle cx="10" cy="10" r="10" class="fill-ui stroke-none"
              ></circle>
              <path
                d="M6.2 10.4l2.5 2.5 5.1-5.6"
                class="stroke-accent dash-unit motion-safe:animate-check-draw motion-safe:anim-delay-fast"
                pathLength="1"
                stroke-width="1.8"
              ></path>
            </svg>
            <span>The fleet follows {card.name}</span>
          </span>
        {/if}
      </RadioGroup.Item>
    {/each}

    {#key chosen}
      <!-- Caw: his box stands on the chosen card, painted over it. -->
      <span
        aria-hidden="true"
        class="pointer-events-none absolute top-(--caw-top) z-3 size-(--caw-peek)"
        in:fade={{
          duration: dur("--duration-base"),
          delay: dur("--duration-base"),
          easing: easeOut,
        }}
        out:fade={{ duration: dur("--duration-base"), easing: easeOut }}
        style:--caw-top="calc(var(--caw-peek-rise) * -1)"
        style:inset-inline-start={index === 0
          ? "calc((100% - var(--spacing-space-3)) / 4 - var(--caw-peek) / 2)"
          : "calc(100% - (100% - var(--spacing-space-3)) / 4 - var(--caw-peek) / 2)"}
      >
        <img
          alt=""
          class="absolute inset-0 size-full origin-(--origin) scale-(--caw-scale) select-none"
          draggable="false"
          src={dark ? PICTURES[chosen].dark : PICTURES[chosen].light}
          style:--origin="50% var(--caw-peek-rise)"
          style:--caw-scale={PICTURES[chosen].scale}
        />
      </span>
    {/key}
  </RadioGroup.Root>
</div>
