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
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { goto } from "$app/navigation";
  import { rowHref } from "../links";
  import RowFault from "../RowFault.svelte";
  import {
    answerProjectOffer,
    dismissProjectJoin,
  } from "../stores/offers.svelte";
  import { stackHold } from "./composer-stack.svelte";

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
    shown?: boolean;
  } = $props();

  /** The card's row: its words on the pill's text edge, its answers a step in from its end, its parts fading as it stands whole or behind; its lines at its top where the person sized it taller. */
  const card = $derived([
    "flex flex-wrap content-start items-center justify-between gap-y-items gap-x-items py-items ps-inset pe-items stack-held transition-fade-slide",
    !shown && "opacity-0 motion-safe:translate-y-2",
  ]);

  /** Its card on the composer's stack: the height the person gave it, and its least, told back. */
  const hold = stackHold();
  let row = $state<HTMLElement | null>(null);
  // Its least: its lines, measured as they change (an answer's pending
  // words, a refusal under them).
  $effect(() => {
    const [held, node] = [hold, row];
    if (!(held && node)) {
      return;
    }
    const measure = () => {
      const { top } = node.getBoundingClientRect();
      let end = 0;
      for (const part of node.children) {
        end = Math.max(end, part.getBoundingClientRect().bottom - top);
      }
      held.floor = Math.ceil(
        end + Number.parseFloat(getComputedStyle(node).paddingBottom)
      );
    };
    measure();
    const sizes = frameObserver(measure);
    sizes.observe(node);
    for (const part of node.children) {
      sizes.observe(part);
    }
    return () => sizes.disconnect();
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
