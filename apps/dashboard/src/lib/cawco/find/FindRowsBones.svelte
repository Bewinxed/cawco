<script lang="ts">
  /**
   * The finder's rows, standing as bones while the hub answers: the bones
   * captured from FindRow (`find-row`, or `find-row-reason` where the row
   * carries the reason it matched on a third line; `-phone` on a phone,
   * where its title wraps). The rows are its children: when `loading` turns
   * false the bones fade and the rows sharpen under them in place
   * (SkeletonOf). Its box is a column the rows stand in as if it were not
   * there, so a reflow list still places each row.
   */
  import { waitWords } from "@cawco/core/words/waits";
  import type { Snippet } from "svelte";
  import findRowBones from "#lib/components/ui/skeleton/bones/find-row.bones.json";
  import findRowPhoneBones from "#lib/components/ui/skeleton/bones/find-row-phone.bones.json";
  import findRowReasonBones from "#lib/components/ui/skeleton/bones/find-row-reason.bones.json";
  import findRowReasonPhoneBones from "#lib/components/ui/skeleton/bones/find-row-reason-phone.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";

  let {
    place,
    typical,
    count,
    loading = true,
    reason = false,
    phone = false,
    class: className,
    children,
  }: {
    /** This place's key on its screen: the shape it last showed is kept under it. */
    place: string;
    /** How many rows stand where this place has never been seen. */
    typical: number;
    /** How many rows landed. */
    count?: number;
    /** The rows are still coming. */
    loading?: boolean;
    /** Each row has the reason line. */
    reason?: boolean;
    phone?: boolean;
    /** Where its box stands in its parent: placement only. */
    class?: string;
    /** The rows, drawn once they have landed. */
    children?: Snippet;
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
  label={waitWords.results}
  bones={BONES[`find-row${reason ? "-reason" : ""}${phone ? "-phone" : ""}`]}
  class={className}
  column
  {count}
  {loading}
  {place}
  typical={{ count: typical }}
>
  {@render children?.()}
</SkeletonOf>
