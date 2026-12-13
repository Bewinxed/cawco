<script lang="ts">
  /**
   * The conversation on screen's Files list, where it stands (the bar's card,
   * FilesFace; the phone's drawer, FilesSheet), and what its rows do there.
   * Choosing an artifact shows it in the session's own panel and Files goes
   * (`close`); chosen from the keyboard, the focus goes on to the panel's
   * name. The artifact the hub would not show is said over the list, with
   * Try again, kept through a reload (refusals.svelte.ts). The empty state's
   * ask and Attach move the focus into the session's composer and Files goes
   * (`leave`); Show in conversation takes the transcript to the message and
   * puts Files away.
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { untrack } from "svelte";
  import { z } from "zod";
  import { failureClause } from "#lib/platform/hub-read.js";
  import { showArtifact } from "../artifact-api";
  import { barGlass } from "../bar-glass.svelte";

  import { refusals } from "../refusals.svelte";
  import { previewsStore } from "../stores/previews.svelte";
  import { askOpenAt } from "../transcript/open-at.svelte";
  import FilesList from "./FilesList.svelte";
  import {
    type AttachmentRow,
    askForAPage,
    attachToSession,
    files,
    focusPanelName,
  } from "./files.svelte";

  let {
    instanceId: given,
    close,
    leave = close,
    picked = close,
    segmented = false,
    onwant,
  }: {
    /** The session whose files these are; the conversation on screen's (`files.session`) where none is given. */
    instanceId?: string;
    close: () => void;
    /** An artifact chosen has been shown in the session's panel; `close` unless said. */
    picked?: () => void;
    /** Files going as the focus moves into the composer; `close` unless said. */
    leave?: () => void;
    /** One list at a time under the segmented control (the phone's drawer). */
    segmented?: boolean;
    /** The height Files would stand at whole, as it changes (FilesList `onwant`). */
    onwant?: (px: number) => void;
  } = $props();

  const instanceId = $derived(given ?? files.session);
  const pickKey = $derived(`files-pick:${instanceId}`);
  const pickRefused = $derived.by(() => {
    const said = refusals.get(pickKey);
    if (!said) {
      return null;
    }
    const asked = PickedArtifact.safeParse(said.asked);
    return asked.success
      ? { reason: said.reason, again: () => pick(asked.data) }
      : null;
  });

  /**
   * The artifact asked for, while the hub shows it. Files goes the moment
   * the session's panel names it, which the hub publishes before it waits
   * for a view to have it on screen (hub artifacts `show`: up to 10 s while
   * the page loads), or once the hub answers, whichever comes first; Files
   * never stands over the panel, under a pointer still on the card, for the
   * page's load (owner: "clicking an artifact opens it but doesn't dismiss
   * the tab").
   */
  let showing = $state<{ id: string; byKeyboard: boolean } | null>(null);
  function shown() {
    const was = showing;
    if (!was) {
      return;
    }
    showing = null;
    picked();
    if (was.byKeyboard) {
      focusPanelName(was.id);
    }
  }
  $effect(() => {
    const frame = instanceId ? previewsStore.previews[instanceId] : undefined;
    if (
      showing &&
      frame?.state === "open" &&
      frame.artifact.id === showing.id
    ) {
      untrack(shown);
    }
  });

  /** What a refused pick asked for, kept as data for Try again. */
  const PickedArtifact = z.object({ id: z.string(), title: z.string() });

  async function pick(artifact: Pick<ArtifactSummary, "id" | "title">) {
    const id = instanceId;
    if (!id) {
      return;
    }
    // Chosen from the keyboard: the focus goes on to the panel's name.
    showing = { id: artifact.id, byKeyboard: !barGlass.byPointer };
    refusals.delete(`files-pick:${id}`);
    try {
      await showArtifact(id, artifact.id);
    } catch (error) {
      // Refused before the panel named it: said over the list, Files stays.
      if (showing?.id === artifact.id) {
        showing = null;
        refusals.set(`files-pick:${id}`, {
          reason: `${artifact.title} was not shown: ${failureClause(error)}. Files stays open.`,
          asked: { id: artifact.id, title: artifact.title },
        });
      }
      return;
    }
    if (showing?.id === artifact.id) {
      shown();
    }
  }

  function ask() {
    if (instanceId && askForAPage(instanceId)) {
      leave();
    }
  }

  function attach() {
    if (instanceId && attachToSession(instanceId)) {
      leave();
    }
  }

  function show(attachment: AttachmentRow) {
    if (instanceId) {
      askOpenAt(instanceId, attachment.messageId);
    }
    close();
  }
</script>

{#if instanceId}
  {#key instanceId}
    <FilesList
      {instanceId}
      onask={ask}
      onattach={attach}
      onpick={pick}
      onshow={show}
      {onwant}
      {pickRefused}
      {segmented}
    />
  {/key}
{/if}
