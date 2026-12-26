<script lang="ts">
  /**
   * A member's Record in its settings (build spec §3.4), its figures drawn
   * by MemberRecordLines. While it reads, its skeleton; a read that failed,
   * the hub's words and Try again.
   */
  import { waitWords } from "@cawco/core/words/waits";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import decisionsMemberRecordBones from "#lib/components/ui/skeleton/bones/decisions-member-record.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import type { RecordRead } from "./decides.svelte";
  import MemberRecordLines from "./MemberRecordLines.svelte";

  let {
    member,
    read,
    projectId,
    now,
    onretry,
  }: {
    /** Whose record: its last shape is kept under its id. */
    member: string;
    read: RecordRead;
    /** The page's project, whose Decisions and sessions the figures open; null on the fleet's page. */
    projectId: string | null;
    /** The moment ages count to, ms epoch. */
    now: number;
    onretry: () => Promise<void>;
  } = $props();
</script>

{#if read.state === "failed"}
  <RowFault reads again={onretry} reason={read.reason} />
{:else}
  <SkeletonOf
    label={waitWords.record}
    loading={read.state === "reading"}
    bones={decisionsMemberRecordBones}
    place={`decisions:member-record:${member}`}
  >
    {#if read.state === "read"}
      <MemberRecordLines {now} {projectId} record={read.record} />
    {/if}
  </SkeletonOf>
{/if}
