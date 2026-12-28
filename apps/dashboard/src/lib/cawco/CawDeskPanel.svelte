<script lang="ts">
  /**
   * Caw's panel on a desk: a floating panel over any screen, opened and
   * closed from the top bar's Ask Caw (Shell; tsk-710, the owner: "still
   * has to be a floating panel, caw's context is overarching"): the trailing
   * side beside a conversation is the conversation's own pane (SideSplit).
   * A row chosen in it shuts it (`onchoose`); words sent from its composer
   * leave it open. What needs you and the notices stand at its
   * top (CawPanel, NeedsCaw's live fleet), and his composer at its foot,
   * about the project in view: the project open in front, or the project
   * of the conversation in front, named on the composer's chip. Its words go
   * to that project's Caw where the hub puts them (conversation.ts
   * `sendToCaw`), and the conversation that has them opens in front as a
   * tab. With no project in view (the board) the composer stands down: Caw
   * is a project's.
   *
   * A phone keeps his head on the bar's glass and his panel opens from it
   * (NeedsCaw, ShellCards); this panel is the desk's alone.
   */
  import { detach } from "@cawco/core/detach";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { IconFolder } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { deskAskOf } from "./caw-panel.svelte";
  import CawPanel from "./home/CawPanel.svelte";
  import { liveFeed } from "./home/caw-feed.svelte";
  import { liveAnswers } from "./home/chat-asks.svelte";
  import { cawQuiet } from "./NeedsCaw.svelte";
  import { sendToCaw, takeBack } from "./project/conversation";
  import { boardStore } from "./stores/board.svelte";
  import { projectsStore } from "./stores/projects.svelte";
  import type { HeldSend } from "./stores/session-start.svelte";
  import Composer from "./transcript/Composer.svelte";
  import { composerFleet } from "./transcript/composer-fleet";
  import { projectOfTab } from "./workspace/tabs";
  import { workspace } from "./workspace/workspace.svelte";

  let {
    homeInFront = false,
    onchoose,
  }: {
    /**
     * A Home that draws what needs him is in front (Shell `homePage`): the
     * panel lists none of it a second time.
     */
    homeInFront?: boolean;
    /** A row was chosen: the panel closes as it opens. */
    onchoose: () => void;
  } = $props();

  /** The project in view: the one open in front, or the conversation in front's. */
  const projectId = $derived.by(() => {
    const tab = workspace.activeTab;
    return (
      projectOfTab(tab) ??
      (tab ? (boardStore.rowOf(tab)?.projectId ?? null) : null)
    );
  });
  // Home leads with no project in view: Caw, a project's, has no composer there.
  const project = $derived(
    projectId && !homeInFront ? projectsStore.project(projectId) : null
  );
  const asking = $derived(project && deskAskOf(project.id));

  /**
   * The person's words to the project's Caw, the conversation that has them
   * opened in front. Refused, they stand back in the field (`takeBack`) with
   * why, whether or not the panel still stands.
   */
  async function ask(to: string, text: string): Promise<void> {
    const said = deskAskOf(to);
    said.sending = true;
    said.refused = undefined;
    let held: HeldSend[] = [];
    try {
      await sendToCaw(
        to,
        text,
        {},
        undefined,
        (id) => workspace.reveal(id),
        (withdrawn) => {
          held = withdrawn;
        }
      );
      said.draft.settle();
    } catch (error) {
      takeBack(said.draft, text, {}, held);
      said.refused = failureWords(error);
    } finally {
      said.sending = false;
    }
  }
</script>

{#snippet scope()}
  {#if project}
    <span
      class={[chipVariants({ variant: "setting" }), "max-w-full"]}
      data-slot="target-chip"
      ><IconFolder /><span
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        data-slot="chip-label">{project.name}</span
      ></span
    >
  {/if}
{/snippet}

<aside
  aria-label="Caw"
  class="flex max-h-160 min-h-0 w-full flex-col"
  data-slot="caw-desk-panel"
>
  <!-- What needs you and the notices: the panel's list, scrolling in it. -->
  <div class="mt-inside min-h-0 flex-1 overflow-y-auto fold-room-0">
    <CawPanel
      answers={liveAnswers}
      feed={liveFeed}
      needsShown={!homeInFront}
      {onchoose}
      quiet={cawQuiet()}
    />
  </div>
  {#if project && asking}
    <div class="flex-none p-inset" data-slot="caw-ask">
      <Composer
        agentName="Caw"
        attach={false}
        draft={asking.draft}
        fleet={composerFleet}
        flush
        lead={scope}
        mentionsFrom={null}
        onstop={() => undefined}
        onsubmit={(text) => detach(ask(project.id, text), "askCaw")}
        sendError={asking.refused}
        sending={asking.sending}
      />
    </div>
  {/if}
</aside>
