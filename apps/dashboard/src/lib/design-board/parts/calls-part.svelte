<script lang="ts" module>
  import { noteReferenceArtifacts } from "#lib/cawco/reference-stand-in.js";
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
  noteReferenceArtifacts();

  /** Each look the owner picks between on the parts page's calls, one to a story. */
  export type CallLook =
    | "you-person"
    | "you-name"
    | "chips-machines"
    | "chips-all"
    | "pick-room"
    | "pick-row"
    | "rows-ruled"
    | "rows-parted";
</script>

<script lang="ts">
  import MessageBody from "#lib/cawco/MessageBody.svelte";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { markLook } from "#lib/cawco/reference-looks.js";
  import { pickKey, pickRecord } from "#lib/cawco/transcript/block-fixture.js";
  import InlineBlockReply from "#lib/cawco/transcript/InlineBlockReply.svelte";
  import SetChangeTable from "#lib/cawco/transcript/SetChangeTable.svelte";
  import { UNLISTED_SHORT } from "#lib/cawco/transcript/set-change-fixture.js";
  import Turn from "#lib/cawco/turn/Turn.svelte";
  import Well from "#lib/cawco/turn/Well.svelte";
  import Who from "#lib/cawco/turn/Who.svelte";
  import { Chip } from "#lib/components/ui/chip/index.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  /**
   * The looks on the parts page only the owner can choose, each drawn as a
   * real state of the real component, light beside dark (SchemePair):
   * - `you-*`: the reader's mark on a turn (Who `youMark`), the kit's person
   *   mark or the name alone, a turn of the agent's under it;
   * - `chips-*`: the state an inline chip says after its words (its chip
   *   and ReferenceFace, as ThingReference draws them), a machine's presence
   *   as its glyph with the stages in words, or every state as its glyph
   *   and its words said to a screen reader;
   * - `pick-*`: a Pick in a reply (InlineBlockReply) on a phone, its acts in
   *   the room it keeps beside it, or on a row of their own above it
   *   (InlineBlock `phoneActs`);
   * - `rows-*`: a ledger's rows (SetChangeTable `rows`), a rule between
   *   them or a gap.
   */
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { AGENT } from "./asks";
  import SchemePair from "./SchemePair.svelte";

  let { look }: { look: CallLook } = $props();

  provideMarkdownFleet(() => liveMarkdown);
  // The pane the part stands in is the session pane (PaneLeaf).
  standOnPane();

  /** A chip's state: its words, the glyph that says it, and whether it is a machine's presence. */
  interface ChipState {
    glyph: GlyphStatus;
    presence: boolean;
    /** The presence's ink, as a machine row's dot draws it online. */
    tone?: "success";
    words: string;
  }
  /** A line of the agent's words with one chip in it, as the transcript draws a reference. */
  interface ChipLine {
    after: string;
    before: string;
    chip: string;
    state: ChipState;
    task?: boolean;
  }
  const LINES: ChipLine[] = [
    {
      before: "It runs on",
      chip: "build-box",
      state: {
        words: "Online",
        glyph: "idle",
        tone: "success",
        presence: true,
      },
      after: "tonight.",
    },
    {
      before: "",
      chip: "nimbus-build-02",
      state: { words: "Offline", glyph: "away", presence: true },
      after: "is away.",
    },
    {
      before: "It's tracked as",
      chip: "Copy the hub's database before every migration",
      task: true,
      state: { words: "Doing", glyph: "working", presence: false },
      after: ".",
    },
    {
      before: "Next is",
      chip: "Run the check on the copy",
      state: { words: "To do", glyph: "queued", presence: false },
      after: ".",
    },
    {
      before: "I'm on",
      chip: "Run the check on a copy of the hub's database",
      state: { words: "Under way", glyph: "working", presence: false },
      after: "now.",
    },
  ];
  const TASK_MARK = markLook({ of: "task" });

  /** Whether a chip's state stands as its glyph in this look. */
  const glyphed = (state: ChipState): boolean =>
    look === "chips-all" || (look === "chips-machines" && state.presence);

  /** The Pick in the agent's reply, as AskParts' PickInReply draws it. */
  const PICK_BLOCK = "Database copy";
  const PICK_SOURCE = `root = Column([copy])
copy = Pick("copy", "Where should the copy of the hub's database go?", [tmp, beside])
tmp = Option("/tmp on build-box", null, "Gone at the next reboot. Nothing else reads it.", true)
beside = Option("Beside the live file", null, "~/.cawco/hub-copy.db: kept, but one typo away from the live one.")`;
</script>

{#snippet taskLead()}
  {@const Glyph = TASK_MARK.glyph}
  <Glyph class="block size-full {TASK_MARK.tone ?? 'text-tx-2'}" />
{/snippet}

<SchemePair>
  {#snippet children()}
    {#if look === "you-person" || look === "you-name"}
      <div
        class="level-pane tx-columns min-w-0 bg-(--ground) pt-space-2 pb-space-6 ps-space-6 pe-space-6 max-desk:ps-space-4 max-desk:pe-space-4"
      >
        <Turn you>
          <Who
            name="You"
            timestamp="2026-11-11T14:02:00Z"
            you
            youMark={look === "you-person" ? "person" : "none"}
          />
          <Well
            ><MessageBody
              said
              source="Run the check on a copy, not the live file."
            /></Well
          >
        </Turn>
        <Turn>
          <Who name={AGENT} timestamp="2026-11-11T14:03:00Z" />
          <MessageBody
            source="I'll copy the hub's database to /tmp on build-box first, then run the check there."
          />
        </Turn>
      </div>
    {:else if look === "chips-machines" || look === "chips-all"}
      <div
        class="level-pane flex min-w-0 flex-col gap-space-3 bg-(--ground) px-space-6 py-space-4 type-body text-tx max-desk:px-space-4"
      >
        {#each LINES as line (line.chip)}
          <!-- Its state in the chip's trail: its words, or in a look that
               draws states as glyphs, the glyph and its words for a reader. -->
          {#snippet stateTrail()}
            {#if glyphed(line.state)}<LiveDot
                status={line.state.glyph}
                tone={line.state.tone}
              /><span class="sr-only">{line.state.words}</span>
            {:else}<span class="text-tx-2">{line.state.words}</span>{/if}
          {/snippet}
          <p class="m-0 max-w-measure">
            {line.before}
            <Chip
              as="span"
              lead={line.task ? taskLead : undefined}
              name={line.chip}
              trail={stateTrail}
              variant="inline"
            />
            {line.after}
          </p>
        {/each}
      </div>
    {:else if look === "pick-room" || look === "pick-row"}
      <div class="level-pane min-w-0 bg-(--ground)">
        <InlineBlockReply
          asked="Run the check on a copy, not the live file."
          before="The copy can stand in one of two places on build-box. Pick one and I'll make it and run the check there:"
          name={PICK_BLOCK}
          phoneActs={look === "pick-room" ? "room" : "row"}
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
        class="level-pane min-w-0 bg-(--ground) px-space-6 py-space-4 max-desk:px-space-4"
      >
        <SetChangeTable
          rows={look === "rows-parted" ? "parted" : "ruled"}
          table={UNLISTED_SHORT}
        />
      </div>
    {/if}
  {/snippet}
</SchemePair>
