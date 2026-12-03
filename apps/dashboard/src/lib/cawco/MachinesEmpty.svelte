<script lang="ts">
  /**
   * The fleet with no machine to run a session on, where the board would
   * be (the wide screen's empty detail, the phone's home): the kit's panel
   * empty (EmptyState's `scene`), placed by its one measure, with Caw at
   * 80px beside the machines figure.
   *
   * - `none`, no machine registered: the two ways in as icon cards, each
   *   opening Add machine on its tab (connect/).
   * - `offline`, machines registered and none online: one line and Check
   *   machines, which opens the top bar's Machines popover, where they are
   *   listed greyed.
   *
   * The cards come in by the list stagger (motion/list-swap). With
   * `present` off Caw leaves; `ongone` says when he has, and the place
   * lets it go.
   */
  import { shellWords } from "@cawco/core/words/shell";
  import { type EmptyAct, EmptyState } from "#lib/components/ui/empty/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import {
    iconCardsVariants,
    iconCardVariants,
  } from "#lib/components/ui/icon-card/index.js";
  import { ListSwap } from "#lib/platform/motion/list-swap.svelte.js";
  import { barGlass } from "./bar-glass.svelte";
  import { connect } from "./connect/installs.svelte";
  import { CONNECT_WAYS } from "./connect/ways";
  import Caw from "./home/Caw.svelte";
  import CardFace from "./project/CardFace.svelte";

  let {
    fleet,
    present = true,
    ongone,
  }: {
    /** No machine registered, or none of them online. */
    fleet: "none" | "offline";
    /** Off: Caw leaves; `ongone` says when he has. */
    present?: boolean;
    ongone?: () => void;
  } = $props();

  /** Caw's side, as on New project. */
  const CAW_SIZE = 80;

  /** The cards come in by the list stagger, once, as the state first shows. */
  const enter = new ListSwap(true);

  /** Machines registered and none online: the top bar's Machines popover lists them. */
  const checkMachines: EmptyAct = {
    haspopup: "dialog",
    label: "Check machines",
    onclick: () => {
      barGlass.open = "machines";
    },
  };
</script>

{#snippet caw()}
  <div data-slot="caw-80">
    <Caw
      next={["ready", "idle"]}
      {ongone}
      {present}
      size={CAW_SIZE}
      status={fleet === "none" ? "ready" : "idle"}
    />
  </div>
{/snippet}

<!-- One empty through both states, so Caw stands through the change and
     moves on by his own `next`. -->
<EmptyState
  actionWidth={fleet === "none" ? "fill" : undefined}
  {caw}
  line={fleet === "none"
    ? "Sessions run on your own machines. Install CawCo on one and it joins this fleet."
    : "Sessions run on a machine that is online. See which ones dropped and why."}
  primary={fleet === "none" ? undefined : checkMachines}
  scene="machines"
  title={fleet === "none" ? shellWords.noMachines : shellWords.noneOnline}
>
  {#snippet more()}
    {#if fleet === "none"}
      <div
        data-slot="icon-cards"
        class={iconCardsVariants({ class: "w-full" })}
        {@attach highlight({
          rows: '[data-slot="icon-card"]',
          selected: '[data-slot="icon-card"][data-open]',
          axis: "xy",
          look: "card",
        })}
      >
        {#each CONNECT_WAYS as card, index (card.route)}
          <button
            data-slot="icon-card"
            aria-haspopup="dialog"
            class={iconCardVariants({ class: "select-none" })}
            data-open={connect.open &&
            connect.id === null &&
            connect.fields.route === card.route
              ? ""
              : undefined}
            onclick={(event) =>
              connect.openNew(event.currentTarget, card.route)}
            type="button"
            style:animation={enter.rowAnim(index)}
          >
            <CardFace
              hue={card.hue}
              icon={card.icon}
              meta={card.meta}
              name={card.name}
            />
          </button>
        {/each}
      </div>
    {/if}
  {/snippet}
</EmptyState>
