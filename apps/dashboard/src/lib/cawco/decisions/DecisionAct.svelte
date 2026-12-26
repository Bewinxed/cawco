<script lang="ts">
  /**
   * A decision page's one act at its foot, where it has one (words.ts
   * `pageAct`), drawn by the desk's page (DecisionPage) and by a phone's
   * sheet (DecisionFoot).
   */
  import type {
    DecisionPageRead,
    DecisionPageSummary,
  } from "@cawco/core/decisions";
  import { MediaQuery } from "svelte/reactivity";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { makeDecisionTasks, sendDecision } from "./decisions-api";
  import { pageAct } from "./words";

  let {
    projectId,
    name,
    shown,
    artifactId,
    docked = false,
    onacted,
    refusal = $bindable(null),
  }: {
    projectId: string;
    name: string;
    /** The page as it stands; nothing is drawn until it is known. */
    shown: DecisionPageSummary | DecisionPageRead | undefined;
    /** The page's artifact, whose open shows I'm done picking carries. */
    artifactId: string | null;
    /** It stands in the docked composer's box, whose corner its own follows. */
    docked?: boolean;
    /** The act went: the page is read again. */
    onacted: () => unknown;
    /** Why the last press didn't go, in the hub's words. */
    refusal?: string | null;
  } = $props();

  const claim = claimPrimary();

  /** Over a page's foot, the size its own Send has there (host Decisions.svelte). */
  const coarse = new MediaQuery("pointer: coarse");
  const pageSize = $derived(coarse.current ? "lg" : "default");

  const primary = $derived(pageAct(name, shown));

  let acting = $state(false);
  let failed = $state(false);

  async function act(which: "send" | "tasks") {
    acting = true;
    failed = false;
    refusal = null;
    try {
      if (which === "send") {
        await sendDecision(projectId, name, artifactId);
      } else {
        await makeDecisionTasks(projectId, name);
      }
      await onacted();
    } catch (error) {
      failed = true;
      refusal = failureWords(error);
    } finally {
      acting = false;
    }
  }
</script>

{#if primary}
  {const { act: does, label, pendingLabel } = $derived(primary)}
  <Button
    primary={claim}
    data-primary
    {failed}
    {label}
    onclick={() => act(does)}
    pending={acting || shown?.state === "making"}
    {pendingLabel}
    shape={docked ? "inset" : undefined}
    size={docked ? "composer" : pageSize}
  />
{/if}
