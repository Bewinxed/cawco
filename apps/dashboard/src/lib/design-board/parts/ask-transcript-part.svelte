<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /** The asks a conversation draws in its turns rather than in its composer. */
  export type AskTranscriptKind = "reach" | "connect" | "pick" | "answered";
</script>

<script lang="ts">
  /**
   * The asks a conversation draws in its turns, on the parts page, each the
   * real component at the transcript's column, light beside dark:
   * - `reach`: a delegate's card (Delegate) with its ask to see another
   *   session's work waiting, which the person allows or denies there as
   *   its parent would;
   * - `connect`: a sign-in asked (ConnectCard), Connect and Not now;
   * - `pick`: a Pick in the agent's reply (InlineBlockReply), answered
   *   where it is drawn;
   * - `answered`: asks as they stand after: a question answered
   *   (QuestionCard), a decision card answered (ParkedRecord), and the
   *   sign-in made (ConnectCard's record).
   * What each reads off the stores is AskParts' seed (asks.ts `seedAsks`).
   */
  import type { ParkedCard } from "@cawco/core/parked";
  import { provideHub } from "#lib/cawco/hub-seam.js";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { pickKey, pickRecord } from "#lib/cawco/transcript/block-fixture.js";
  import ConnectCard from "#lib/cawco/transcript/ConnectCard.svelte";
  import Delegate from "#lib/cawco/transcript/Delegate.svelte";
  import InlineBlockReply from "#lib/cawco/transcript/InlineBlockReply.svelte";
  import ParkedRecord from "#lib/cawco/transcript/ParkedRecord.svelte";
  import {
    createCall,
    DECISION_CARD,
  } from "#lib/cawco/transcript/parked-fixtures.js";
  import QuestionCard from "#lib/cawco/transcript/QuestionCard.svelte";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { hubThrough } from "#lib/platform/hub.js";
  import {
    AGENT,
    ANSWERED_QUESTION,
    CONNECT_CALL,
    CONNECTING,
    DELEGATE_CALL,
  } from "./asks";
  import SchemePair from "./SchemePair.svelte";

  let { kind }: { kind: AskTranscriptKind } = $props();

  // The hub live, the session's machine online: the asks as the person answers them.
  provideHub({
    state: "connected",
    machineOffline: false,
    client: hubThrough(fetch),
  });
  provideMarkdownFleet(() => liveMarkdown);

  /** The decision card, answered with its recommended option. */
  const DECIDED: ParkedCard = {
    ...DECISION_CARD,
    state: "answered",
    answer: { at: "2026-11-24T09:24:00.000Z", options: ["tray"], note: "" },
  };

  /** The Pick in the agent's reply, as it wrote it: two places for the copy. */
  const PICK_BLOCK = "Database copy";
  const PICK_SOURCE = `root = Column([copy])
copy = Pick("copy", "Where should the copy of the hub's database go?", [tmp, beside])
tmp = Option("/tmp on build-box", null, "Gone at the next reboot. Nothing else reads it.", true)
beside = Option("Beside the live file", null, "~/.cawco/hub-copy.db: kept, but one typo away from the live one.")`;

  // The pane the part stands in is the session pane (PaneLeaf).
  standOnPane();
</script>

<SchemePair>
  {#snippet children()}
    {#if kind === "pick"}
      <div class="level-pane min-w-0 bg-(--ground)">
        <InlineBlockReply
          asked="Run the check on a copy, not the live file."
          before="The copy can stand in one of two places on build-box. Pick one and I'll make it and run the check there:"
          name={PICK_BLOCK}
          picks={{
            [pickKey(PICK_BLOCK, "copy")]: {
              open: true,
              record: pickRecord(PICK_BLOCK, "copy", {}),
            },
          }}
          source={PICK_SOURCE}
        />
      </div>
    {:else}
      <div
        class="level-pane tx-columns flex min-w-0 flex-col gap-space-4 bg-(--ground) py-space-4 ps-space-6 pe-space-6 max-desk:ps-space-4 max-desk:pe-space-4"
      >
        {#if kind === "reach"}
          <Delegate message={DELEGATE_CALL} />
        {:else if kind === "connect"}
          <ConnectCard
            answer={null}
            asker={AGENT}
            instanceId={CONNECTING}
            message={CONNECT_CALL}
          />
        {:else}
          <QuestionCard asker={AGENT} message={ANSWERED_QUESTION} />
          <ParkedRecord
            asker={AGENT}
            items={[DECIDED]}
            message={createCall(DECIDED)}
          />
          <ConnectCard
            answer={{
              outcome: "connected",
              server: "linear",
              as: "platform-bot@northwind.example",
              access: "write",
            }}
            asker={AGENT}
            instanceId={CONNECTING}
            message={CONNECT_CALL}
          />
        {/if}
      </div>
    {/if}
  {/snippet}
</SchemePair>
