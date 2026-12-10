<script lang="ts">
  /**
   * The channel choice: two cards side by side at every width, the kit's
   * one pick (OptionGroup: its tiles the cards, its gliding pill the one
   * selection frame that moves between them), and Caw as a still picture
   * standing behind the chosen card and looking over its top edge.
   *
   * `chosen` is what the person picked; `current` is the channel the fleet
   * follows now, and only that card says so.
   */
  import type { BinaryUpdateChannels } from "@cawco/core/binary-updates";
  import { blur, fade } from "svelte/transition";
  import lightNightly from "#lib/assets/caw/channel-nightly.png";
  import darkNightly from "#lib/assets/caw/channel-nightly-dark.png";
  import lightStable from "#lib/assets/caw/channel-stable.png";
  import darkStable from "#lib/assets/caw/channel-stable-dark.png";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { dur, easeOut } from "#lib/platform/motion/curves.svelte.js";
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

  const release = (channel: Channel) => channels?.channels[channel];
</script>

<!-- Room above the cards for Caw's box, so nothing overlaps the header. -->
<div
  class="pt-caw-peek-rise"
  style:--caw-peek="var(--spacing-channel-cards-caw-peek)"
  style:--caw-peek-rise="var(--spacing-channel-cards-caw-peek-rise)"
  style:--channel-card-max="var(--spacing-channel-cards-channel-card-max)"
  style:--tiles-cols="repeat(2, minmax(0, var(--channel-card-max)))"
  style:--tiles-cols-phone="repeat(2, minmax(0, var(--channel-card-max)))"
>
  <div class="relative w-cards-w">
    <OptionGroup
      aria-label="Channel"
      data-cards
      layout="tiles"
      rows="own"
      bind:value={
        () => [chosen],
        (next) => {
          chosen =
            CARDS.find((card) => card.channel === next[0])?.channel ?? chosen;
        }
      }
    >
      {#each CARDS as card (card.channel)}
        {@const found = release(card.channel)}
        <OptionGroupItem value={card.channel}>
          <span data-slot="name" class="text-tx type-label">{card.name}</span>
          <span class="grid type-meta">
            <span class="text-tx-2">{card.description}</span>
            <span class="mt-space-2 text-tx">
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
                class="mt-space-2 flex items-center gap-space-2 mark-line text-tx"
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
          </span>
        </OptionGroupItem>
      {/each}
    </OptionGroup>

    {#key chosen}
      <!-- Caw: his box stands on the chosen card, painted over it. -->
      <span
        aria-hidden="true"
        class={[
          "pointer-events-none absolute -top-22.75 z-3 size-40",
          index === 0 ? "start-channel-caw-first" : "start-channel-caw-second",
        ]}
        in:fade={{
          duration: dur("--duration-base"),
          delay: dur("--duration-base"),
          easing: easeOut,
        }}
        out:fade={{ duration: dur("--duration-base"), easing: easeOut }}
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
  </div>
</div>
