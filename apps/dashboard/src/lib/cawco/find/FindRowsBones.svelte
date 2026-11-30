<script lang="ts">
  /**
   * The finder's rows while the hub answers: the bones captured from
   * FindRow (`find-row`, or `find-row-reason` where the row carries the
   * reason it matched on a third line; `-phone` on a phone, where its title
   * wraps), `count` of them. The answer's rows are other keyed items of the
   * list that replace this place, so no content stands inside.
   */
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";

  let {
    slot,
    count,
    reason = false,
    phone = false,
  }: {
    /** This place's key on its screen: the shape it last showed is kept under it. */
    slot: string;
    /** How many rows stand. */
    count: number;
    /** Each row has the reason line. */
    reason?: boolean;
    phone?: boolean;
  } = $props();
</script>

<SkeletonOf
  name={`find-row${reason ? "-reason" : ""}${phone ? "-phone" : ""}`}
  {slot}
  loading
  typical={{ count }}
/>
