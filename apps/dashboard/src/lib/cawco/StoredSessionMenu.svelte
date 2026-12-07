<script lang="ts">
  import type { NeutralSessionInfo } from "@cawco/core/session-messages";
  import { transcriptWords } from "@cawco/core/words/transcript";
  /**
   * Right-click on a stored session, wherever one is listed. The row itself stays
   * a link — the trigger only wraps it, so it keeps its place in the tab order and
   * the context-menu key still reaches this menu from the keyboard.
   *
   * As LiveSessionMenu: Fork stays pending in the menu and says a refusal
   * there, Rename edits the row's title where it stands (`onrename`), and
   * Delete transcript asks first in the menu itself (the kit's AskFirst),
   * which keeps the machine's refusal under its question.
   */
  import type { Snippet } from "svelte";
  import {
    Asker,
    AskFirst,
    type AskFirstRequest,
  } from "#lib/components/ui/ask-first/index.js";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.js";
  import {
    IconArrowRight,
    IconExternal,
    IconFork,
    IconPenLine,
    IconTrash,
  } from "#lib/icons.js";
  import { goto } from "$app/navigation";
  import ContextMenuCopyItem from "./ContextMenuCopyItem.svelte";
  import { continueInNewSession } from "./continue.svelte";
  import { answeredOr } from "./hub/control";
  import { conversationHref, instanceForSession, sessionTitle } from "./links";
  import { startFork } from "./spawn/new-session.svelte";
  import { boardStore } from "./stores/board.svelte";
  import { deleteTranscript } from "./stores/machines";
  import OpenItems from "./workspace/OpenItems.svelte";
  import { focusAfterMenu } from "./workspace/open-beside.svelte";

  let {
    machineId,
    info,
    onrename,
    children,
  }: {
    machineId: string;
    info: NeutralSessionInfo;
    /** The row's title becomes a field where it stands. */
    onrename: () => void;
    children: Snippet;
  } = $props();

  const href = $derived(
    conversationHref(info.sessionId, boardStore.instanceIndex, {
      machineId,
      cwd: info.cwd,
    })
  );

  /** The hub's row for this conversation, when the hub keeps one. */
  const row = $derived(
    instanceForSession(boardStore.instanceIndex, info.sessionId, {
      machineId,
      cwd: info.cwd,
    })
  );
  const title = $derived(sessionTitle(info, row));

  /** The menu stands open. */
  let open = $state(false);
  /** What an act asks first, asked in the menu itself (AskFirst). */
  const asker = new Asker<AskFirstRequest>();
  $effect(() => {
    if (!open) {
      asker.dismiss();
    }
  });

  /**
   * Rename opens the field once the menu has let go of focus (LiveSessionMenu).
   */
  let renameAsked = false;
  function closeFocus(event: Event): void {
    if (renameAsked) {
      renameAsked = false;
      event.preventDefault();
      onrename();
      return;
    }
    focusAfterMenu(event);
  }

  async function askDelete() {
    await asker.ask({
      title: "Delete this transcript?",
      body: `“${title}” is removed from ${info.cwd || "this machine"}, for good. Nothing else on the machine is touched.`,
      confirmLabel: "Delete transcript",
      destructive: true,
      pendingLabel: "Deleting…",
      run: async () =>
        answeredOr(
          machineId,
          await deleteTranscript(
            machineId,
            info.sessionId,
            info.cwd || undefined,
            info.harness
          ),
          "whether the transcript was deleted is not known"
        ),
    });
  }

  /** The page leaves for the fork once the hub has made it; a refusal, or no answer, stays in the item. */
  async function fork() {
    const forked = await startFork({
      machineId,
      cwd: info.cwd ?? "",
      sessionId: info.sessionId,
      harness: info.harness,
    });
    // No mode to run in: the New Session form took it.
    if (!forked) {
      return;
    }
    const instanceId = answeredOr(
      machineId,
      forked,
      "whether the fork started is not known"
    );
    await goto(conversationHref(instanceId, boardStore.instanceIndex));
  }
</script>

<!-- Built on the row's first hover or focus, as LiveSessionMenu's is. -->
<ContextMenu.Lazy box="none" bind:open>
  {#snippet trigger(props)}
    <div {...props}>{@render children()}</div>
  {/snippet}

  <ContextMenu.Content onCloseAutoFocus={closeFocus}>
    <AskFirst
      {asker}
      ondone={() => {
        open = false;
      }}
    >
      <OpenItems
        context={{
          machine: machineId,
          cwd: info.cwd ?? "",
          harness: info.harness,
        }}
        {href}
        sessionId={info.sessionId}
      />
      <ContextMenu.Item
        onSelect={() =>
          continueInNewSession({
            instanceId: info.sessionId,
            machineId,
            cwd: info.cwd ?? "",
            harness: info.harness,
            title,
          })}
      >
        <IconArrowRight />
        <span>{transcriptWords.continueInNew}</span>
      </ContextMenu.Item>
      <ContextMenu.Item
        onSelect={() => window.open(href, "_blank", "noopener")}
      >
        <IconExternal />
        <span>Open in new tab</span>
      </ContextMenu.Item>
      <ContextMenu.PendingItem
        icon={IconFork}
        label={transcriptWords.forkFromHere}
        pendingLabel="Forking…"
        run={fork}
      />

      <ContextMenu.Separator />

      <ContextMenu.Item
        onSelect={() => {
          renameAsked = true;
        }}
      >
        <IconPenLine />
        <span>Rename</span>
      </ContextMenu.Item>
      <ContextMenuCopyItem
        disabled={!info.cwd}
        text={info.cwd ?? ""}
        what="Path"
      >
        Copy path
      </ContextMenuCopyItem>
      <ContextMenuCopyItem text={info.sessionId} what="Session id">
        Copy session id
      </ContextMenuCopyItem>

      <ContextMenu.Separator />

      <ContextMenu.Item
        onSelect={(event) => {
          event.preventDefault();
          askDelete();
        }}
        variant="destructive"
      >
        <IconTrash />
        <span>Delete transcript</span>
      </ContextMenu.Item>
    </AskFirst>
  </ContextMenu.Content>
</ContextMenu.Lazy>
