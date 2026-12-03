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
   * its bar. Light beside dark.
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import { untrack } from "svelte";
  import { provideHub } from "#lib/cawco/hub-seam.js";
  import { minimizedAsks } from "#lib/cawco/minimized-asks.svelte.js";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import DirectionStandIn from "#lib/cawco/transcript/DirectionStandIn.svelte";
  import type { ComposerAsk } from "#lib/cawco/transcript/grown-ask.svelte.js";
  import {
    DECISION_CARD,
    TWO_DIRECTIONS,
  } from "#lib/cawco/transcript/parked-fixtures.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { hubThrough } from "#lib/platform/hub.js";
  import {
    AGENT,
    type AskMade,
    COMPOSER_ASKS,
    type ComposerAskKind,
  } from "./asks";
  import SchemePair from "./SchemePair.svelte";

  let { kind }: { kind: AskPartKind } = $props();

  // The hub live, the session's machine online: the ask as the person answers it.
  provideHub({
    state: "connected",
    machineOffline: false,
    client: hubThrough(fetch),
  });

  const frame = $props.id();
  /** A press the fixture answers with nothing: answering is the conversation's. */
  const nothing = () => null;

  /** The ask `kind` names, as the conversation hands it to the composer in `scheme`'s pane. */
  function askOf(of: AskPartKind, scheme: "light" | "dark"): ComposerAsk {
    if (of === "decision" || of === "directions") {
      return {
        kind: "parked",
        item: of === "decision" ? DECISION_CARD : TWO_DIRECTIONS,
        asker: AGENT,
        more: 0,
        choices: {},
        elsewhere: null,
        drawing: direction,
        onpick: nothing,
        onchoose: nothing,
        onwords: nothing,
        onanswered: () => undefined,
      };
    }
    const made: AskMade = COMPOSER_ASKS[of]();
    // Its own id in each pane, the same on every load: a minimized one is
    // kept by its id for the tab's life.
    const request = { ...made.request, requestId: `parts-${of}-${scheme}` };
    const asker = made.asker ?? AGENT;
    if (of === "minimized") {
      minimizedAsks.set(request.requestId, true);
    }
    return { request, more: made.more, asker, onanswer: nothing };
  }

  const asks = untrack(() => ({
    light: askOf(kind, "light"),
    dark: askOf(kind, "dark"),
  }));
  const drafts = { light: new ComposerDraft(), dark: new ComposerDraft() };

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
          '[data-prompt-shown] [data-slot="option"]'
        ),
      ].find((option) => option.textContent?.includes("Other"));
      if (!other) {
        frameId = tries < 120 ? requestAnimationFrame(step) : 0;
        return;
      }
      other.click();
      frameId = requestAnimationFrame(() => {
        const field = node.querySelector<HTMLInputElement>("input[data-other]");
        if (!field) {
          return;
        }
        field.value =
          "On build-box, but under ~/scratch so it survives a reboot";
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  };

  /** How tall the conversation's ground stands: room over the pill for what the ask holds. */
  const TALL: Partial<Record<AskPartKind, string>> = {
    edit: "h-150",
    fleetMemory: "h-150",
    plan: "h-150",
    startingSet: "h-180",
    twoInOne: "h-150",
    directions: "h-180",
    decision: "h-150",
    minimized: "h-44",
  };

  // The pane the part stands in is the session pane (PaneLeaf).
  standOnPane();
</script>

<!-- A direction as the graph's stage draws it. -->
{#snippet direction(_pick: ParkedPick, one: ParkedDirection)}
  <DirectionStandIn direction={one} />
{/snippet}

<SchemePair>
  {#snippet children(scheme)}
    <div
      class={[
        "level-pane relative min-w-0 overflow-clip bg-(--ground) contain-layout",
        TALL[kind] ?? "h-120",
      ]}
      {@attach kind === "other" ? typeOther : undefined}
    >
      <div class="pointer-events-none absolute inset-0 z-1">
        <Composer
          agentName={AGENT}
          ask={asks[scheme]}
          draft={drafts[scheme]}
          fleet={composerFleet}
          onstop={() => undefined}
          onsubmit={() => undefined}
          showing={`parts-ask-${frame}-${scheme}`}
        />
      </div>
    </div>
  {/snippet}
</SchemePair>
