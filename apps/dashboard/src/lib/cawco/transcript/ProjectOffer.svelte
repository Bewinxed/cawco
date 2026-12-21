<script lang="ts">
  import type {
    ProjectOfferAccepted,
    ProjectOfferSummary,
  } from "@cawco/core/frames";
  /**
   * "Make this a project" (Projects §2, "Caw suggests, you escalate"): the
   * one offer a plain session gets when it outgrows itself, a card grown out
   * of the composer on its stack (composer-stack.svelte.ts), behind the
   * parked ask and the away note. Quiet by design: no needs-you pill, no
   * attention hue, one sentence naming why, and two answers. Either answer is
   * the last word: a session is never offered again. The stack's card is its
   * ground; it draws none of its own. As tall as the person sized it by its
   * top edge (StackCard), its row at the top, never under that row.
   */
  import { offerWords } from "@cawco/core/words/offers";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { IconClose, IconFolder } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { goto } from "$app/navigation";
  import { rowHref } from "../links";
  import RowFault from "../RowFault.svelte";
  import {
    answerProjectOffer,
    dismissProjectJoin,
  } from "../stores/offers.svelte";
  import {
    keepFloor,
    partsShown,
    type StackShown,
    stackHold,
  } from "./composer-stack.svelte";
  import { FLOORS } from "./stack-floors";

  const primary = claimPrimary();

  let {
    instanceId,
    offer,
    joined,
    shown = true,
  }: {
    instanceId: string;
    /** The offer standing; gone once it is answered. */
    offer: ProjectOfferSummary | undefined;
    /** What answering it joined: the card says so where the offer stood. */
    joined: ProjectOfferAccepted | undefined;
    /** Its parts are up: the card stands whole in front. Behind, they fade under the small form that names it. */
    shown?: StackShown;
  } = $props();

  /** The card's row: its words on the pill's text edge, its answers a step in from its end, its parts fading as it stands whole or behind; its lines at its top, clear of the card's handle, where the person sized it taller. */
  const card = $derived([
    "flex flex-wrap content-start items-center justify-between gap-y-items gap-x-items pt-groups pb-items ps-inset pe-items stack-held transition-fade-slide",
    partsShown(shown),
  ]);

  /** Its card on the composer's stack: the height the person gave it, and its least, told back. */
  const hold = stackHold();
  let row = $state<HTMLElement | null>(null);
  // Its least: its lines, kept as they change (an answer's pending words, a
  // refusal under them).
  $effect(() => {
    const [held, node] = [hold, row];
    if (!(held && node)) {
      return;
    }
    return keepFloor(
      held,
      (sizes) => {
        sizes.observe(node);
        sizes.observeChildren(node);
      },
      () => FLOORS.offer(node)
    );
  });

  // The project joined is put away by its Close or a hand that pulls the
  // card down; an offer waits for its answer.
  $effect(() => {
    if (hold) {
      hold.putAway =
        joined && !offer
          ? () => {
              dismissProjectJoin(instanceId);
              return true;
            }
          : undefined;
    }
  });

  let pending = $state<"accept" | "dismiss" | null>(null);
  let refused = $state("");

  const joinedLine = $derived(
    joined ? offerWords.joined(joined.project.name) : ""
  );

  async function answer(which: "accept" | "dismiss"): Promise<void> {
    pending = which;
    refused = "";
    try {
      const accepted = await answerProjectOffer(instanceId, which);
      if (accepted?.conversation) {
        // A new project: its conversation sets it up, with the session's
        // plan already on its board.
        await goto(rowHref(accepted.conversation));
      }
    } catch (error) {
      refused = failureWords(error);
    } finally {
      pending = null;
    }
  }
</script>

{#if joined && !offer}
  <!-- The answer, where the question stood: what it joined, the way there,
       and a way to put the card away. -->
  <section
    bind:this={row}
    class={card}
    style:--stack-h={hold?.height}
    style:--stack-floor={hold?.floorLength}
    data-floor-of="offer"
    data-sheet-grip
    aria-label={offerWords.joinedLabel}
    data-offer={instanceId}
    role="status"
  >
    <p
      class="mark-line flex items-center mark-inside min-w-0 grow shrink basis-ch-24 type-body text-tx"
    >
      <IconFolder
        data-project-offer-glyph
        aria-hidden="true"
        class="size-icon-16 flex-none text-tx-2"
      />
      <span>{joinedLine}</span>
    </p>
    <div data-slot="actions" class="flex gap-items ms-auto">
      <Button
        fit="prompt"
        href="/project/{encodeURIComponent(joined.project.id)}"
        size="sm"
        {primary}>{offerWords.openProject(joined.project.name)}</Button
      >
      <Button
        aria-label={offerWords.putAway}
        icon={IconClose}
        onclick={() => dismissProjectJoin(instanceId)}
        size="icon-sm"
        variant="ghost"
      />
    </div>
  </section>
{:else if offer}
  <section
    bind:this={row}
    class={card}
    style:--stack-h={hold?.height}
    style:--stack-floor={hold?.floorLength}
    data-floor-of="offer"
    data-sheet-grip
    aria-label={offerWords.offerLabel}
    data-offer={instanceId}
  >
    <p
      class="mark-line flex items-center mark-inside min-w-0 grow shrink basis-ch-24 type-body text-tx"
    >
      <IconFolder
        data-project-offer-glyph
        aria-hidden="true"
        class="size-icon-16 flex-none text-tx-2"
      />
      <span>{offer.line}</span>
    </p>
    <div data-slot="actions" class="flex gap-items ms-auto">
      <Button
        fit="prompt"
        disabled={pending !== null}
        label={offerWords.notNow}
        onclick={() => answer("dismiss")}
        pending={pending === "dismiss"}
        size="sm"
        variant="ghost"
      />
      <Button
        {primary}
        fit="prompt"
        disabled={pending !== null}
        failed={!!refused}
        icon={IconFolder}
        label={offerWords.createProject}
        onclick={() => answer("accept")}
        pending={pending === "accept"}
        pendingLabel={offerWords.makingProject}
        size="sm"
      />
    </div>
    <RowFault data-project-offer-refused class="basis-full" reason={refused} />
  </section>
{/if}
