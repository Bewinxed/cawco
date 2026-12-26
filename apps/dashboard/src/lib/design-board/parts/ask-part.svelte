<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /** Every ask this part grows the composer into: the hub's parked kinds (asks.ts), and a pick put outside a tool call. */
  export type AskPartKind = ComposerAskKind | "decision" | "directions";
</script>

<script lang="ts">
  /**
   * An ask on the parts page as the person meets it: the real composer
   * (Composer) docked at the foot of a conversation's ground and grown into
   * the ask, which stands in it (Prompt for a permission, a question or a
   * browser ask; ParkedPrompt for a pick put outside a tool call). `kind`
   * names which (asks.ts `COMPOSER_ASKS`, or a decision card or a design's
   * directions, parked-fixtures.ts). Typed words on the Other line are
   * typed as a person types them; a minimized question stands folded to
   * its bar. Drawn once, in the graph's scheme.
   */
  import {
    type ParkedDirection,
    type ParkedPick,
    parkedId,
  } from "@cawco/core/parked";
  import { onMount, untrack } from "svelte";
  import { minimizedCards } from "#lib/cawco/minimized-cards.svelte.js";
  import { OWN_FIELD } from "#lib/cawco/question.js";
  import { AskRun } from "#lib/cawco/transcript/ask-run.svelte.js";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import DirectionStandIn from "#lib/cawco/transcript/fixtures/DirectionStandIn.svelte";
  import type { ComposerAsk } from "#lib/cawco/transcript/grown-ask.svelte.js";
  import {
    DECISION_CARD,
    TWO_DIRECTIONS,
  } from "#lib/cawco/transcript/parked-fixtures.js";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { numberOf } from "#lib/platform/motion/curves.svelte.js";
  import {
    AGENT,
    type AskMade,
    COMPOSER_ASKS,
    type ComposerAskKind,
  } from "./asks";
  import { SESSIONS } from "./fleet";
  import PartFrame from "./PartFrame.svelte";

  let {
    kind,
    draftLines = 0,
  }: {
    kind: AskPartKind;
    /**
     * Lines of a draft written under the ask once it has grown, typed into
     * its field, which keeps the keys and stands open to its whole height.
     */
    draftLines?: number;
  } = $props();

  const frame = $props.id();
  /** A press the fixture answers with nothing: answering is the conversation's. */
  const nothing = () => null;

  /** The run ask `id` stands first in, those behind it named alone. */
  const runOf = (id: string, behind: readonly string[] = []) =>
    new AskRun({ stands: () => true, waiting: () => [id, ...behind] });

  /** The ask `kind` names, as the conversation hands it to the composer. */
  function askOf(of: AskPartKind): ComposerAsk {
    if (of === "decision" || of === "directions") {
      return {
        kind: "parked",
        // Put by the parts fleet's asking session, whose mark heads it.
        item: {
          ...(of === "decision" ? DECISION_CARD : TWO_DIRECTIONS),
          askedBy: SESSIONS.asking,
        },
        asker: AGENT,
        from: null,
        run: runOf(
          parkedId(of === "decision" ? DECISION_CARD : TWO_DIRECTIONS)
        ),
        choices: {},
        elsewhere: null,
        drawing: direction,
        piece: cardPiece,
        onpick: nothing,
        onchoose: nothing,
        onwords: nothing,
        onanswered: () => undefined,
        onopen: () => Promise.resolve(null),
      };
    }
    const made: AskMade = COMPOSER_ASKS[of]();
    // Its own id, the same on every load: a minimized one is kept by its id
    // for the tab's life.
    const request = { ...made.request, requestId: `parts-${of}` };
    const asker = made.asker ?? AGENT;
    if (of === "minimized") {
      minimizedCards.fold(request.requestId);
    }
    return {
      request,
      run: runOf(request.requestId, made.behind),
      asker,
      from: made.asker ?? null,
      onanswer: nothing,
    };
  }

  const ask = untrack(() => askOf(kind));

  // A minimized question is this browser's own keeping (minimized-cards),
  // which a page draws once its first paint lets go: the Shell lets go in
  // the app, and no Shell stands on the parts page, so this part does.
  onMount(() => {
    if (kind === "minimized") {
      firstRender.release();
    }
  });
  const draft = new ComposerDraft();

  /**
   * Opens the Other line and types an answer in it, as a person does, once
   * the card has grown: its Other option pressed, then the words.
   */
  const typeOther = (node: HTMLElement) => {
    let frameId = 0;
    let tries = 0;
    const step = () => {
      tries += 1;
      const other = [
        ...node.querySelectorAll<HTMLElement>(
          '[data-slot="hitl"][data-state="open"] [data-slot="option"]'
        ),
      ].find((option) => option.textContent?.includes("Other"));
      if (!other) {
        frameId = tries < 120 ? requestAnimationFrame(step) : 0;
        return;
      }
      other.click();
      frameId = requestAnimationFrame(() => {
        const field = node.querySelector<HTMLElement>(OWN_FIELD);
        if (!field) {
          return;
        }
        field.focus();
        document.execCommand(
          "insertText",
          false,
          "On build-box, but under ~/scratch so it survives a reboot"
        );
      });
    };
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  };

  /** A reply being written while the question waits, `lines` lines long. */
  const DRAFT = [
    "Before I pick, a few things about the scratch volume:",
    "it is the 2 TB NVMe on build-box, mounted at /mnt/scratch,",
    "and it is wiped only when I reformat it by hand.",
    "The nightly backup skips it, so nothing there is safe for good.",
    "The CI runners write their caches there too, under /mnt/scratch/ci,",
    "so keep the new folder out of that tree.",
    "Disk is at 61% today; the logs rotate weekly.",
    "If it fills, the runners fail before anything else does.",
    "Permissions: it belongs to the builders group, mode 2775.",
    "Your agent user is in that group already.",
    "So ~/scratch on build-box is a symlink to /mnt/scratch/agents.",
    "Use that, and tell me the full path once it is made.",
  ];

  /**
   * Writes `draftLines` lines into the field once the card has grown, as a
   * person writing under the question does: the field takes the keys with
   * them.
   */
  const typeDraft = (node: HTMLElement) => {
    let frameId = 0;
    let tries = 0;
    const step = () => {
      tries += 1;
      if (
        !node.querySelector(
          '[data-slot="hitl"][data-state="open"] [data-slot="option"]'
        )
      ) {
        frameId = tries < 120 ? requestAnimationFrame(step) : 0;
        return;
      }
      draft.ask(DRAFT.slice(0, draftLines).join("\n"));
    };
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  };

  /** What stands highest in the dock: the ask grown over the pill, or, with none up (a question folded to its bar), the tray row's bar. */
  const HIGHEST = ['[data-slot="ask"]', '[data-slot="lift"]'];

  /** Its top in `box`'s layout px, through its offset parents: a transform (the composer's rise, the shape's scale) moves none of it. */
  function topIn(node: HTMLElement, box: HTMLElement): number | null {
    let y = 0;
    let at: Element | null = node;
    while (at instanceof HTMLElement && at !== box) {
      y += at.offsetTop;
      at = at.offsetParent;
    }
    return at === box ? y : null;
  }

  /**
   * The pane stands as tall as its card, with the composer's own room over
   * it (`sections` step the grown ask keeps under the dock's top,
   * composer-stack.svelte.ts `room`). The composer lays out in a stage
   * taller than any card, docked at the pane's foot, so the room it gives
   * the card never shrinks with the pane; the pane shows the stage's foot
   * and clips the empty room above it.
   */
  const fitCard = (pane: HTMLElement) => {
    const stage = pane.querySelector<HTMLElement>('[data-slot="ask-stage"]');
    if (!stage) {
      return;
    }
    const room = numberOf("--spacing-sections");
    const highest = () =>
      HIGHEST.map((slot) => stage.querySelector<HTMLElement>(slot)).find(
        (node) => node !== null
      ) ?? null;
    const fit = () => {
      const node = highest();
      const top = node ? topIn(node, stage) : null;
      if (top !== null) {
        pane.style.blockSize = `${stage.offsetHeight - top + room}px`;
      }
    };
    // Read and written in the frame after a resize (frameObserver).
    const sizes = frameObserver(fit);
    let watched: HTMLElement | null = null;
    const watch = () => {
      const node = highest();
      if (node && node !== watched) {
        sizes.observe(node);
        watched = node;
      }
    };
    // The ask mounts once the composer has grown into it.
    // The pill grows under the card as a draft gains lines, lifting it.
    const pill = stage.querySelector<HTMLElement>('[data-slot="cin"]');
    if (pill) {
      sizes.observe(pill);
    }
    const mounts = new MutationObserver(watch);
    mounts.observe(stage, { childList: true, subtree: true });
    watch();
    return () => {
      mounts.disconnect();
      sizes.disconnect();
    };
  };
</script>

<!-- A direction as the graph's stage draws it. -->
{#snippet cardPiece()}{/snippet}

{#snippet direction(_pick: ParkedPick, one: ParkedDirection)}
  <DirectionStandIn direction={one} />
{/snippet}

<PartFrame>
  <div
    class="level-pane relative h-120 min-w-0 overflow-clip fold-flat ground-here contain-layout"
    {@attach fitCard}
    {@attach kind === "other" ? typeOther : undefined}
    {@attach draftLines > 0 ? typeDraft : undefined}
  >
    <div data-slot="ask-stage" class="absolute inset-x-0 bottom-0 h-240">
      <div class="pointer-events-none absolute inset-0 z-1">
        <Composer
          agentName={AGENT}
          {ask}
          {draft}
          fleet={composerFleet}
          onstop={() => undefined}
          onsubmit={() => undefined}
          showing={`parts-ask-${frame}`}
        />
      </div>
    </div>
  </div>
</PartFrame>
