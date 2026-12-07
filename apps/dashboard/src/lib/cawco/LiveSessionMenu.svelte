<script lang="ts">
  import { machineLabel } from "@cawco/core/machine-names";
  import type { InstanceRow } from "@cawco/core/protocol";
  /**
   * Right-click (long-press on touch, the menu key on a focused row) on a
   * session, wherever one is listed: the rail, a project's page, the Fleet
   * board. Keep and Discard are what a spin-off is waiting on, so they only
   * appear on one (NEW.md §1). Fork and Stop decide as the peek header's menu
   * does: Fork needs a conversation and its machine, Stop a live process.
   *
   * Every action keeps the person on the row they asked from (DESIGN.md, The
   * Stay In Context Rule): Fork and Keep stay pending in the menu and say a
   * refusal there; Stop and Archive say what is on its way and what did not
   * go on the row itself (session-acts); Rename edits the row's title where
   * it stands (`onrename`); a delete, an archive of its workspace, a
   * removal and a discard ask first in the menu itself (the kit's AskFirst:
   * the menu becomes the question), and the page stays live.
   *
   * The row is the trigger itself: `children` is handed the trigger's props
   * and spreads them on its own root element, so a table row stays a `<tr>`.
   */
  import { CONTROL_SPIN_OFF_HELD } from "@cawco/core/session/controls";
  import { unhandled } from "@cawco/core/unhandled";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { holdsNothing } from "@cawco/core/workspace/controls";
  import type { Snippet } from "svelte";
  import {
    Asker,
    AskFirst,
    type AskFirstRequest,
  } from "#lib/components/ui/ask-first/index.js";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.js";
  import {
    IconArchive,
    IconArrowRight,
    IconCheck,
    IconFork,
    IconPenLine,
    IconStop,
    IconTrash,
    IconUnarchive,
  } from "#lib/icons.js";
  import { goto } from "$app/navigation";
  import AccountSubmenu from "./accounts/AccountSubmenu.svelte";
  import ContextMenuCopyItem from "./ContextMenuCopyItem.svelte";
  import { continueInNewSession } from "./continue.svelte";
  import {
    archive,
    archivedRow,
    endedUnseen,
    home,
    unarchive,
  } from "./home/home-state.svelte";
  import { answeredOr, didntAnswer } from "./hub/control";
  import { conversationHref } from "./links";
  import { heldByMove } from "./move.svelte";
  import { stopOnRow } from "./session-acts.svelte";
  import { sessionName } from "./session-name";
  import { startFork } from "./spawn/new-session.svelte";
  import { asksStore } from "./stores/asks.svelte";
  import { boardStore } from "./stores/board.svelte";
  import {
    archiveWorkspace,
    deleteTranscript,
    machineControl,
    removeSession,
    workspaceHeld,
    workspaceWaiting,
  } from "./stores/machines";
  import { discardSession, keepSession } from "./stores/row-acts.svelte";
  import { sessionsStore } from "./stores/sessions.svelte";
  import { TRY_AGAIN } from "./unanswered";
  import OpenItems from "./workspace/OpenItems.svelte";
  import { focusAfterMenu } from "./workspace/open-beside.svelte";

  interface Props {
    /** The row, spreading the trigger's props on its root element. */
    children: Snippet<[Record<string, unknown>]>;
    instance: InstanceRow;
    /** Set only where the row is listed as finished: takes it off the list. */
    onarchive?: () => void;
    /** The row's title becomes a field where it stands. */
    onrename: () => void;
  }

  let { instance, onarchive, onrename, children }: Props = $props();

  /** The menu stands open. */
  let open = $state(false);
  /** What an act asks first, asked in the menu itself (AskFirst). */
  const asker = new Asker<AskFirstRequest>();
  $effect(() => {
    if (!open) {
      asker.dismiss();
    }
  });

  const href = $derived(
    conversationHref(instance.id, boardStore.instanceIndex)
  );
  const scratch = $derived(instance.kind === "scratch");
  const running = $derived(
    instance.status === "running" || instance.status === "starting"
  );
  /** Stopping now cuts a turn short: the item says so. */
  const midTurn = $derived(
    running && asksStore.activityOf(instance.id) === "working"
  );

  const session = $derived(sessionsStore.session(instance.id) ?? null);
  /** The SDK session a fork branches from. */
  const forkable = $derived(session?.sessionId ?? instance.sessionId ?? null);
  const machine = $derived(
    boardStore.machines.find(
      (entry) => entry.machineId === instance.machineId
    ) ?? null
  );

  /**
   * Rename was chosen: the title's field opens once the menu has let go of
   * focus (its close would hand focus back to the row and blur the field).
   * A question asked under the row keeps the focus it took, as the field
   * does.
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

  /**
   * The menu stays open, the item "Forking…", until the hub has made the
   * fork; then the page leaves for it. A refusal stays in the item.
   */
  async function fork() {
    if (!(forkable && machine)) {
      return;
    }
    const forked = await startFork({
      machineId: machine.machineId,
      cwd: session?.cwd || instance.cwd,
      sessionId: forkable,
      harness: instance.harness,
    });
    // No mode to run in: the New Session form took it.
    if (!forked) {
      return;
    }
    await goto(
      conversationHref(
        answeredOr(
          machine.machineId,
          forked,
          "whether the fork started is not known"
        ),
        boardStore.instanceIndex
      )
    );
  }

  /**
   * A start that failed before the harness named a conversation: there is no
   * transcript to delete and no process to discard, so this is the only way
   * its row leaves the board.
   */
  const neverStarted = $derived(
    !instance.sessionId &&
      instance.status !== "running" &&
      instance.status !== "starting" &&
      !heldByMove(instance.id)
  );

  /**
   * Asleep with a transcript: the conversation lives on its machine, and
   * deleting it there is how the session leaves — the hub drops the row once
   * the machine confirms.
   */
  const asleepWithTranscript = $derived(
    Boolean(instance.sessionId) &&
      instance.status !== "running" &&
      instance.status !== "starting"
  );

  async function askDeleteTranscript() {
    const { sessionId } = instance;
    if (!sessionId) {
      return;
    }
    await asker.ask({
      title: "Delete this transcript?",
      body: `“${sessionName(instance.id, {}, instance.cwd).label}” is removed from ${instance.cwd || "this machine"}, for good. Nothing else on the machine is touched.`,
      confirmLabel: "Delete transcript",
      destructive: true,
      pendingLabel: "Deleting…",
      run: async () =>
        answeredOr(
          instance.machineId,
          await deleteTranscript(
            instance.machineId,
            sessionId,
            instance.cwd || undefined,
            instance.harness
          ),
          "whether the transcript was deleted is not known"
        ),
    });
  }

  /** The workspace whose damaged record keeps this session from running. */
  const damagedWorkspace = $derived(
    instance.damaged?.remedy === "archive"
      ? instance.damaged.workspaceId
      : undefined
  );
  /**
   * The workspace of its own the session runs in, which Archive workspace
   * archives: the one whose damaged record keeps it from running, else its
   * work item's (core `InstanceRow.workspaceId`, the board's read of its
   * item). None on a session with no workspace of its own.
   */
  const ownWorkspace = $derived(
    damagedWorkspace ?? instance.workspaceId ?? undefined
  );

  /**
   * Reads what the workspace's private copy of its folder holds that is
   * nowhere else before asking (on Linux a view of the folder itself, whose
   * folder an archive never touches; a clone on the Mac). Held
   * work turns the question into Keep or Save and archive, which has its
   * machine write it to a carry before deleting anything. A read that fails
   * asks plainly: the hub reads again on archive and refuses in its own
   * words what it cannot read.
   */
  async function askArchiveWorkspace() {
    const workspaceId = ownWorkspace;
    if (!workspaceId) {
      return;
    }
    const where = machine ? machineLabel(machine.hostname) : "its machine";
    const [held, waiting] = await Promise.all([
      workspaceHeld(workspaceId).catch(() => undefined),
      workspaceWaiting(workspaceId),
    ]);
    // What it serves that still waits on him, named: confirming archives it
    // anyway, his decision (the hub refuses one he didn't confirm).
    const stillWaiting =
      waiting.length > 0
        ? [sidebarWords.archiveStillWaiting(waiting.map((one) => one.title))]
        : [];
    const anyway = waiting.length > 0;
    if (held && !holdsNothing(held)) {
      await asker.ask({
        title: sidebarWords.archiveHeldTitle,
        body: [
          sidebarWords.archiveHeldWhat(
            held.path,
            held.machine,
            held.holds,
            held.size
          ),
          sidebarWords.archiveHeldSave(held.machine),
          ...stillWaiting,
        ],
        cancelLabel: sidebarWords.archiveHeldKeep,
        confirmLabel: sidebarWords.archiveHeldConfirm,
        destructive: true,
        pendingLabel: sidebarWords.archiveHeldPending,
        run: () => archiveWorkspace(workspaceId, { discard: true, anyway }),
      });
      return;
    }
    await asker.ask({
      title: sidebarWords.archiveWorkspaceTitle,
      body: [
        // A damaged one says why it cannot run first; every one, what goes.
        ...(damagedWorkspace
          ? [sidebarWords.archiveWorkspaceDamaged(instance.damaged?.file ?? "")]
          : []),
        sidebarWords.archiveWorkspaceGoes(where),
        ...stillWaiting,
      ],
      confirmLabel: sidebarWords.archiveWorkspace,
      destructive: true,
      pendingLabel: sidebarWords.archiveWorkspacePending,
      run: () => archiveWorkspace(workspaceId, { anyway }),
    });
  }

  async function askRemove() {
    await asker.ask({
      title: "Remove this session?",
      body: "It never started, so there is no transcript to lose.",
      confirmLabel: "Remove session",
      destructive: true,
      pendingLabel: "Removing…",
      run: () => removeSession(instance.id),
    });
  }

  /**
   * A spin-off may or may not have a worktree of its own (`scratch.worktree`
   * at its spawn): its machine reads what that worktree holds that is
   * nowhere else, and the question names it and that a discard keeps it as
   * a carry. A read that fails, or no worktree, asks in words naming what
   * the spawn made, whichever it was; the machine saves a carry either way.
   */
  async function askDiscard() {
    const read = await machineControl(
      instance.machineId,
      CONTROL_SPIN_OFF_HELD,
      [instance.id]
    ).catch(() => null);
    const where = machine ? machineLabel(machine.hostname) : "its machine";
    let body: string | string[];
    switch (read?.kind) {
      case undefined:
        body =
          "The session stops, and whatever the spawn created for it, such as its worktree and its transcript, goes with it for good.";
        break;
      case "unanswered":
        body = [
          didntAnswer(instance.machineId, read, {
            missed: "the read of its worktree didn't come back",
            outcome: "what it holds is not known",
            again: TRY_AGAIN,
          }),
          `A discard stops the session and the worktree and transcript go. Any work in it is saved first, as a carry on ${where} (in ~/.cawco/carries).`,
        ];
        break;
      case "answered": {
        const held = read.value;
        body =
          held && (held.ahead > 0 || held.dirty > 0)
            ? [
                `Its worktree ${held.path} holds work that is nowhere else: ${held.holds}.`,
                `The session stops and the worktree and transcript go. That work is saved first, as a carry on ${where} (in ~/.cawco/carries).`,
              ]
            : "The session stops, and whatever the spawn created for it, such as its worktree and its transcript, goes with it for good.";
        break;
      }
      default:
        unhandled("read", read);
    }
    await asker.ask({
      title: "Discard this spin-off?",
      body,
      confirmLabel: "Discard spin-off",
      destructive: true,
      pendingLabel: "Discarding…",
      run: async () =>
        answeredOr(
          instance.machineId,
          await discardSession(instance.id, instance.machineId),
          "whether the spin-off was discarded is not known"
        ),
    });
  }
</script>

<!-- Built on the row's first hover or focus (ContextMenu.Lazy): a list
     draws a row per session, and the menu was half of each. -->
<ContextMenu.Lazy bind:open>
  {#snippet trigger(props)}
    {@render children(props)}
  {/snippet}

  <ContextMenu.Content onCloseAutoFocus={closeFocus}>
    <AskFirst
      {asker}
      ondone={() => {
        open = false;
      }}
    >
      <OpenItems {href} sessionId={instance.id} />
      <ContextMenu.PendingItem
        disabled={!(forkable && machine)}
        icon={IconFork}
        label="Fork"
        pendingLabel="Forking…"
        run={fork}
      />
      <ContextMenu.Item
        onSelect={() =>
          continueInNewSession({
            instanceId: instance.id,
            machineId: instance.machineId,
            cwd: instance.cwd,
            harness: instance.harness,
            model: instance.model ?? undefined,
            title: sessionName(instance.id, {}, instance.cwd).label,
          })}
      >
        <IconArrowRight />
        <span>Continue in new session…</span>
      </ContextMenu.Item>
      <AccountSubmenu {instance} />
      {#if running}
        <ContextMenu.Item
          onSelect={() => stopOnRow(instance.id, instance.machineId)}
        >
          <IconStop />
          <span>{midTurn ? "Stop mid-turn" : "Stop"}</span>
        </ContextMenu.Item>
      {/if}
      {#if onarchive}
        <ContextMenu.Item onSelect={onarchive}>
          <IconArchive />
          <span>Archive</span>
        </ContextMenu.Item>
      {:else if archivedRow(instance)}
        <ContextMenu.Item onSelect={() => unarchive([instance])}>
          <IconUnarchive />
          <span>Unarchive</span>
        </ContextMenu.Item>
      {:else if endedUnseen(instance) && home.archivable(instance)}
        <!-- Ended and listed in Finished, wherever this row is drawn. -->
        <ContextMenu.Item onSelect={() => archive(home.treeOf(instance.id))}>
          <IconArchive />
          <span>Archive</span>
        </ContextMenu.Item>
      {/if}
      <ContextMenu.Item
        onSelect={() => {
          renameAsked = true;
        }}
      >
        <IconPenLine />
        <span>Rename</span>
      </ContextMenu.Item>

      {#if asleepWithTranscript}
        <ContextMenu.Separator />
        <ContextMenu.Item
          onSelect={(event) => {
            event.preventDefault();
            askDeleteTranscript();
          }}
          variant="destructive"
        >
          <IconTrash />
          <span>Delete transcript</span>
        </ContextMenu.Item>
      {/if}

      {#if ownWorkspace}
        <ContextMenu.Separator />
        <ContextMenu.Item
          onSelect={(event) => {
            event.preventDefault();
            askArchiveWorkspace();
          }}
          variant="destructive"
        >
          <IconArchive />
          <span>{sidebarWords.archiveWorkspace}</span>
        </ContextMenu.Item>
      {/if}

      {#if neverStarted}
        <ContextMenu.Separator />
        <ContextMenu.Item
          onSelect={(event) => {
            event.preventDefault();
            askRemove();
          }}
          variant="destructive"
        >
          <IconTrash />
          <span>Remove session</span>
        </ContextMenu.Item>
      {/if}

      {#if scratch}
        <ContextMenu.Separator />
        <ContextMenu.PendingItem
          icon={IconCheck}
          label="Keep"
          pendingLabel="Keeping…"
          run={async () =>
            answeredOr(
              instance.machineId,
              await keepSession(instance.id),
              "it is kept, and its transcript may still be hidden from the catalog"
            )}
        />
        <ContextMenu.Item
          onSelect={(event) => {
            event.preventDefault();
            askDiscard();
          }}
          variant="destructive"
        >
          <IconTrash />
          <span>Discard</span>
        </ContextMenu.Item>
      {/if}

      <ContextMenu.Separator />

      <ContextMenuCopyItem
        disabled={!instance.cwd}
        text={instance.cwd}
        what="Path"
      >
        Copy path
      </ContextMenuCopyItem>
      <ContextMenuCopyItem text={instance.id} what="Session id">
        Copy id
      </ContextMenuCopyItem>
    </AskFirst>
  </ContextMenu.Content>
</ContextMenu.Lazy>
