<script lang="ts" module>
  import type { SuggestionChip } from "#lib/cawco/transcript/SuggestionChipRow.svelte";
  import type { Message } from "#lib/cawco/types.js";

  const SESSION = "bones-transcript";
  const at = (minute: number) =>
    new Date(Date.UTC(2026, 10, 24, 9, minute)).toISOString();

  /**
   * A few turns of a conversation, as the transcript draws them: the
   * reader's ask, the answer, its calls, and what it said of them. Each run
   * of words sets one line at most widths, so the capture holds a few
   * layers rather than one per place a long paragraph wraps; the screen's
   * typical shape grows the answer's runs to their usual lines
   * (TranscriptWaiting).
   */
  const ASK: Message = {
    id: "turn-ask",
    instanceId: SESSION,
    type: "user",
    content: "Why does the tray's panel jump?",
    timestamp: at(12),
  };
  const ANSWER: Message = {
    id: "turn-answer",
    instanceId: SESSION,
    type: "assistant",
    content:
      "The tail grows as its rows land.\n\nI'll read the tail and its panel.",
    timestamp: at(13),
  };
  const call = (id: string, tool: string, input: Record<string, unknown>) =>
    ({
      id,
      instanceId: SESSION,
      type: "tool.use",
      content: "",
      timestamp: at(13),
      toolCallId: id,
      metadata: { toolName: tool, toolInput: input, toolStatus: "success" },
    }) satisfies Message;
  const CALLS: Message[] = [
    call("call-read-tail", "Read", {
      file_path: "apps/dashboard/src/lib/cawco/transcript/DelegateTray.svelte",
    }),
    call("call-grep-panel", "Grep", {
      pattern: "DelegateTray",
      path: "apps/dashboard/src/lib/cawco",
    }),
    call("call-read-tray", "Read", {
      file_path: "apps/dashboard/src/lib/cawco/transcript/DelegateTray.svelte",
    }),
  ];
  const AFTER: Message = {
    id: "turn-after",
    instanceId: SESSION,
    type: "assistant",
    content: "Found it: the tail's height.",
    timestamp: at(14),
  };

  /** The last thing a session said, on its card. */
  const SAID =
    "The copy is done and the totals match.\n\nThe old rows are still there.";

  /** What a draft about a release note is likely to need. */
  const CHIPS: SuggestionChip[] = [
    {
      candidate: {
        id: "skill:clean-copy",
        kind: "skill",
        name: "clean-copy",
        description: "Cut interface copy that shouldn't exist.",
      },
      noul: 0.92,
    },
    {
      candidate: {
        id: "mcp:github",
        kind: "mcp",
        name: "github",
        description: "Issues, pull requests and releases.",
      },
      noul: 0.78,
    },
    {
      candidate: {
        id: "skill:humanizer",
        kind: "skill",
        name: "humanizer",
        description: "Rewrite text so it reads like the writer.",
      },
      noul: 0.66,
    },
  ];
</script>

<script lang="ts">
  /**
   * The transcript's pieces: a few turns as the transcript draws them, the
   * last words on a session's card, and the suggested-skill chips over the
   * composer.
   */
  import MessageBody from "#lib/cawco/MessageBody.svelte";
  import MessageRow from "#lib/cawco/transcript/MessageRow.svelte";
  import TranscriptRow from "#lib/cawco/transcript/Row.svelte";
  import SuggestionChipRow from "#lib/cawco/transcript/SuggestionChipRow.svelte";
  import ToolGroup from "#lib/cawco/transcript/ToolGroup.svelte";
  import { MOCK_PICTURE } from "#lib/components/ui/skeleton/fixtures/skeleton-pieces.svelte";
  import Piece from "../Piece.svelte";
</script>

<!-- The turns stand on the pane's foot as the transcript's last rows do:
     the room above them (`data-bones-stretch`) takes the pane's height
     under SkeletonOf's `fill`. -->
<Piece name="transcript-turns">
  <div class="px-inset tx-columns">
    <div data-bones-stretch></div>
    <TranscriptRow>
      {#snippet children()}
        <MessageRow agentName="Claude" message={ASK} />
      {/snippet}
    </TranscriptRow>
    <TranscriptRow>
      {#snippet children()}
        <MessageRow agentName="Claude" message={ANSWER} />
      {/snippet}
    </TranscriptRow>
    <TranscriptRow>
      {#snippet children()}
        <ToolGroup messages={CALLS} />
      {/snippet}
    </TranscriptRow>
    <TranscriptRow>
      {#snippet children()}
        <MessageRow agentName="Claude" message={AFTER} />
      {/snippet}
    </TranscriptRow>
  </div>
</Piece>
<Piece name="session-card-said">
  <div class="w-session-card max-w-full"><MessageBody source={SAID} /></div>
</Piece>
<Piece name="transcript-suggestion-chips">
  <SuggestionChipRow chips={CHIPS} onchoose={() => undefined} />
</Piece>
<!-- A shot's picture well, as tall as its frame (`data-bones-stretch`,
     SkeletonOf's `fill`): a card's up to 240px, a thumbnail's 48px, its
     corners the frame's (the picture as the box's ground: a square <img>
     reads as a circle's). -->
<Piece name="transcript-shot" narrowest={48}>
  <div
    class="h-12 rounded-sm bg-(image:--picture) bg-cover bg-center"
    data-bones-stretch
    style:--picture={`url("${MOCK_PICTURE}")`}
  ></div>
</Piece>
