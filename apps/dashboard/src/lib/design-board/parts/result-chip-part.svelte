<script lang="ts" module>
  import { noteReferenceArtifacts } from "#lib/cawco/reference-stand-in.js";
  import { seedParts } from "./fleet";
  import { answerResults } from "./result-fixtures";

  // The parts' fleet, the hub's answers for what each card's work made, and
  // the artifacts a fixture's words name, once a page.
  seedParts();
  answerResults();
  noteReferenceArtifacts();
</script>

<script lang="ts">
  /**
   * What finished work made, as it comes back in its report (ReportMade):
   * the outcome its delegate headed with, then what lives in CawCo drawn in
   * place at the card's full width (a landed change, a design), then a
   * result chip for each thing it made elsewhere, each with its live state
   * (a commit on main or pushed, a pull request open, a post sent, a deploy
   * failed). Light beside dark. `menu`: the first chip's acts open, as its
   * chevron opens them.
   */
  import { tick } from "svelte";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import ReportMade from "#lib/cawco/ReportMade.svelte";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { HEADLINES, RESULT_ITEMS } from "./result-fixtures";
  import SchemePair from "./SchemePair.svelte";

  let {
    card,
    menu = false,
    ask,
  }: {
    /** Which work's report: a change on main, a pull request, a post, a deploy, a design. */
    card: keyof typeof RESULT_ITEMS;
    /** The first chip's acts stand open. */
    menu?: boolean;
    /** The act picked in its menu, asking first: its words, as the menu says them. */
    ask?: string;
  } = $props();

  provideMarkdownFleet(() => liveMarkdown);
  standOnPane();

  let frame = $state<HTMLElement>();
  /** Opens the first chip's acts as a press on its chevron does, once the hub's answer drew it. */
  async function openActs(): Promise<void> {
    for (let at = 0; at < 50 && frame; at += 1) {
      const trigger = frame.querySelector<HTMLElement>('[data-slot="acts"]');
      if (trigger) {
        trigger.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            button: 0,
            pointerType: "mouse",
          })
        );
        if (ask) {
          await pickAct(ask);
        }
        return;
      }
      await new Promise((settle) => requestAnimationFrame(settle));
      await tick();
    }
  }
  /** Picks the act named `words` in the open menu, as a press on it does. */
  async function pickAct(words: string): Promise<void> {
    for (let at = 0; at < 50; at += 1) {
      const item = [
        ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ].find((one) => one.textContent?.trim() === words);
      if (item) {
        item.click();
        return;
      }
      await new Promise((settle) => requestAnimationFrame(settle));
    }
  }
  $effect(() => {
    if (menu && frame) {
      openActs();
    }
  });

  /** The done chips a design result changed, as the tray draws them. */
  const TRAY = [
    "Nightly migrations on a copy",
    "Ledger cursor kept across restarts",
    "Release post on X",
  ];
</script>

{#snippet stage()}
  <!-- The changed part, as its design graph draws it: the tray's done chips. -->
  <div
    class={wellVariants({
      class: "flex h-full flex-wrap content-start gap-space-2 p-space-4",
    })}
  >
    {#each TRAY as words (words)}
      <span class={chipVariants({ variant: "tray", class: "px-space-3" })}
        >{words}</span
      >
    {/each}
  </div>
{/snippet}

<!-- Open, the menu stands under its chip: the frame keeps room for it. -->
<div bind:this={frame} class={["w-full", menu && "pb-60"]}>
  <SchemePair>
    {#snippet children()}
      <article
        class="level-pane flex min-w-0 flex-col gap-space-3 bg-(--ground) px-space-4 py-space-4"
      >
        <p class="m-0 max-w-measure type-body text-tx text-pretty">
          {HEADLINES[card]}
        </p>
        <ReportMade item={RESULT_ITEMS[card]} {stage} />
      </article>
    {/snippet}
  </SchemePair>
</div>
