<script lang="ts">
  /**
   * A conversation's Files list, where it stands (the pane's Files tab,
   * FilesView), and what its rows do there.
   * Choosing an artifact turns the pane to the session's own panel at once,
   * which stands on it while its page is on its way
   * (preview/open-in-panel.ts), and says so (`picked`), for the focus to go
   * there and come back to its card (SideSplit). One the hub would not show brings the pane back to
   * this list (`refused`), the refusal said over it with Try again, kept
   * through a reload (refusals.svelte.ts); one an address asked for (a chip
   * on a task's page, reference-open.svelte.ts `openRefusedIn`) is said here
   * the same way. The empty state's
   * ask and Attach move the focus into the session's composer and Files goes
   * (`leave`); Show in conversation takes the transcript to the message and
   * puts Files away.
   */
  import { ARTIFACT_KINDS } from "@cawco/core/artifact-kinds";
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { z } from "zod";
  import { failureClause } from "#lib/platform/hub-read.js";
  import { barGlass } from "../bar-glass.svelte";
  import { openInPanel } from "../preview/open-in-panel";
  import { openRefusedIn } from "../reference-open.svelte";
  import { refusals } from "../refusals.svelte";
  import { askOpenAt } from "../transcript/open-at.svelte";
  import FilesList from "./FilesList.svelte";
  import {
    type AttachmentRow,
    askForAPage,
    attachToSession,
  } from "./files.svelte";

  let {
    instanceId,
    close,
    leave = close,
    picked,
    refused,
    tabbed = false,
  }: {
    /** The session whose files these are. */
    instanceId: string;
    close: () => void;
    /** Artifact `id` was chosen, from the keyboard or not: the pane turns to it. */
    picked: (id: string, byKeyboard: boolean) => void;
    /** The hub would not show the artifact chosen, and the panel is back on what it showed: the refusal is said here. */
    refused: () => void;
    /** Files going as the focus moves into the composer; `close` unless said. */
    leave?: () => void;
    /** One list at a time, chosen by a switch (FilesList `tabbed`). */
    tabbed?: boolean;
  } = $props();

  const pickKey = $derived(`files-pick:${instanceId}`);
  const pickRefused = $derived.by(() => {
    const said = refusals.get(pickKey);
    if (!said) {
      return openRefusedIn(instanceId);
    }
    const asked = PickedArtifact.safeParse(said.asked);
    return asked.success
      ? { reason: said.reason, again: () => pick(asked.data) }
      : null;
  });

  /** What a refused pick asked for, kept as data for Try again: the artifact as the list had it. */
  const PickedArtifact = z.object({
    ask: z.string(),
    id: z.string(),
    kind: z.enum(ARTIFACT_KINDS),
    name: z.string(),
    project: z.string().optional(),
    title: z.string(),
  });

  async function pick(
    artifact: Pick<
      ArtifactSummary,
      "ask" | "id" | "kind" | "name" | "project" | "title"
    >
  ) {
    const session = instanceId;
    if (!session) {
      return;
    }
    const { id, title, project } = artifact;
    const listed = {
      ask: artifact.ask,
      kind: artifact.kind,
      name: artifact.name,
      title,
      ...(project ? { project } : {}),
    };
    refusals.delete(`files-pick:${session}`);
    const addressed = openRefusedIn(session);
    if (addressed) {
      refusals.delete(addressed.key);
    }
    const opening = openInPanel(session, id, { listed });
    picked(id, !barGlass.byPointer);
    try {
      await opening;
    } catch (error) {
      refusals.set(`files-pick:${session}`, {
        reason: `${title} was not shown: ${failureClause(error)}. The panel stays as it was.`,
        asked: { id, ...listed },
      });
      refused();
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

{#key instanceId}
  <FilesList
    {instanceId}
    onask={ask}
    onattach={attach}
    onpick={pick}
    onshow={show}
    {pickRefused}
    {tabbed}
  />
{/key}
