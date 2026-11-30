<script lang="ts">
  /**
   * The finder's rows while the hub answers: the bones captured from
   * FindRow (`find-row`, or `find-row-reason` where the row carries the
   * reason it matched on a third line; `-phone` on a phone, where its title
   * wraps), `count` of them. The answer's rows are other keyed items of the
   * list that replace this place, so no content stands inside.
   */
  import findRowBones from "#lib/components/ui/skeleton/bones/find-row.bones.json";
  import findRowPhoneBones from "#lib/components/ui/skeleton/bones/find-row-phone.bones.json";
  import findRowReasonBones from "#lib/components/ui/skeleton/bones/find-row-reason.bones.json";
  import findRowReasonPhoneBones from "#lib/components/ui/skeleton/bones/find-row-reason-phone.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";

  let {
    place,
    count,
    reason = false,
    phone = false,
  }: {
    /** This place's key on its screen: the shape it last showed is kept under it. */
    place: string;
    /** How many rows stand. */
    count: number;
    /** Each row has the reason line. */
    reason?: boolean;
    phone?: boolean;
  } = $props();

  /** Each row's bones, by its piece's name. */
  const BONES = {
    "find-row": findRowBones,
    "find-row-reason": findRowReasonBones,
    "find-row-phone": findRowPhoneBones,
    "find-row-reason-phone": findRowReasonPhoneBones,
  };
</script>

<SkeletonOf
  bones={BONES[`find-row${reason ? "-reason" : ""}${phone ? "-phone" : ""}`]}
  {place}
  loading
  typical={{ count }}
/>
