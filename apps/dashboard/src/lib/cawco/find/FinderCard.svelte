<script lang="ts" module>
  import { boardStore } from "../stores/board.svelte";
  import {
    FinderState,
    type MachineAct,
    type Opening,
  } from "./finder-state.svelte";

  /**
   * The dashboard's one finder: what was typed is there again when it opens
   * again, as Jump is shut and opened.
   */
  const finder = new FinderState();
</script>

<script lang="ts">
  /**
   * Find in Jump's card (ShellCards; ⌘K through the shell's shortcuts,
   * shell-shortcut.ts): the finder's contents, opening what it finds where
   * the dashboard opens it.
   *
   * - A session or a stored session: its conversation. At a moment,
   *   `?at=<docId>` with the engine's own record id (a transcript record's
   *   uuid, an opencode message id), and `&match=` for each word it matched
   *   on, which the transcript scrolls to, those words in view, and marks.
   * - A task: its project with its sheet open (`?task=`); a routine: open
   *   in its project's Routines tab (a fleet routine has none, and ↵
   *   stays); a project: its page.
   * - A machine: the machines, opened onto it (bar-glass `showMachine`);
   *   "Start a session here" opens the new-session dialog on it;
   *   "See what runs here" asks the finder for its name, which every session
   *   on it answers to.
   * - An artifact or a decision: its session, with it in front of the panel; a commit or a file: the session that made it.
   */
  import { artifactStopHref } from "@cawco/core/artifact-needs";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { barGlass } from "../bar-glass.svelte";

  import { conversationHref, routineHref } from "../links";
  import { atMoment } from "../transcript/open-at.svelte";
  import Finder from "./Finder.svelte";
  import type { FindMoment, FindResult, WaitingItem } from "./find-client";
  import { momentTerms } from "./find-rows";

  let { phone = false, onclose }: { phone?: boolean; onclose: () => void } =
    $props();

  /** The finder's field, which takes the focus as the card opens. */
  let field = $state<HTMLInputElement | null>(null);

  onMount(() => {
    finder.open();
    // Once the card is shown (ui/top-layer): hidden, a field takes none.
    const frame = requestAnimationFrame(() =>
      field?.focus({ preventScroll: true })
    );
    return () => {
      cancelAnimationFrame(frame);
      finder.close();
    };
  });

  // Words handed over to be found in every session (bar-glass `jumpWith`).
  $effect(() => {
    const words = barGlass.jumpWords;
    if (words !== null) {
      barGlass.jumpWords = null;
      finder.text = words;
      finder.showFind();
      finder.ask();
    }
  });

  const at = (href: string, moment: FindMoment | null) =>
    atMoment(href, moment?.docId, moment ? momentTerms(moment) : []);

  const sessionHref = (id: string, machineId?: string) =>
    conversationHref(
      id,
      boardStore.instanceIndex,
      machineId ? { machineId } : undefined
    );

  const taskHref = (projectId: string, taskId: string) =>
    `/project/${encodeURIComponent(projectId)}?task=${encodeURIComponent(taskId)}`;

  /** Where a result opens; null when it has nowhere to yet. */
  function hrefOf(
    result: FindResult,
    moment: FindMoment | null
  ): string | null {
    switch (result.kind) {
      case "conversation": {
        const href = sessionHref(
          result.instanceId ?? result.sessionId ?? result.id,
          result.machine.id
        );
        // The session a pasted link names opens at the link's moment.
        const { linked } = finder;
        return linked &&
          (linked.id === result.id || linked.id === result.instanceId)
          ? atMoment(href, linked.at)
          : at(href, moment);
      }
      case "task":
        return result.project
          ? taskHref(result.project.id, result.taskId)
          : null;
      case "routine":
        return routineHref({
          id: result.id,
          projectId: result.project?.id ?? null,
        });
      case "project":
        return `/project/${encodeURIComponent(result.id)}`;
      case "artifact":
      case "decision":
        // Its session, where the panel stands on it as it opens (workspace.svelte.ts `followUrl`).
        return artifactStopHref(result.conversation.id, result.id, {
          top: true,
        });
      case "commit":
      case "file":
        return sessionHref(result.conversation.id);
      case "machine":
        break;
    }
    return null;
  }

  async function go(href: string | null) {
    if (href === null) {
      return;
    }
    onclose();
    await goto(href);
  }

  async function opened({ result, moment }: Opening) {
    if (result.kind === "machine") {
      // The machines, opened onto this one, where Jump stands (the phone's
      // sidebar, on a phone; Shell).
      barGlass.showMachine(result.id, barGlass.openerOf("jump"));
      return;
    }
    await go(hrefOf(result, moment));
  }

  async function openedWaiting(item: WaitingItem) {
    switch (item.kind) {
      case "artifact":
      case "decision":
        if (item.conversation) {
          await go(
            artifactStopHref(item.conversation.id, item.id, { top: true })
          );
        }
        return;
      case "report":
        await go(item.conversation ? sessionHref(item.conversation.id) : null);
        return;
      case "task": {
        const taskId = item.id.slice(item.id.indexOf(":") + 1);
        await go(item.project ? taskHref(item.project.id, taskId) : null);
        return;
      }
      default:
    }
  }

  async function machine(result: FindResult, act: MachineAct) {
    if (act === "start") {
      await go(`/session?spawn=${encodeURIComponent(result.id)}`);
      return;
    }
    finder.text = `${result.title} `;
    finder.chosen = null;
    finder.peeked = null;
    finder.unfolded.clear();
    finder.ask();
  }
</script>

<!-- It fills its card: on a phone's sheet the field stays at its foot over
     the keyboard, and the best match nearest it however many rows the words
     leave. -->
<Finder
  class="flex-1"
  {finder}
  {onclose}
  onmachine={machine}
  onopen={opened}
  onopenwaiting={openedWaiting}
  {phone}
  bind:field
/>
