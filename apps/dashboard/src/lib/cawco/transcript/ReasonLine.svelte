<script lang="ts">
  /**
   * What did not go through and has no agent to take it up: a message no
   * session read, or something the person pressed. In the failure ink, small,
   * under the row it is about, each CawCo link in it its chip. A call an
   * agent made and read the answer of is Refusal's.
   */
  import type { HTMLAttributes } from "svelte/elements";
  import LineWords from "./LineWords.svelte";

  let {
    said,
    class: className,
    ...rest
  }: { said: string } & HTMLAttributes<HTMLParagraphElement> = $props();
</script>

<p
  data-slot="reason"
  class={["mb-0 type-meta text-danger text-pretty wrap-anywhere", className]}
  {...rest}
>
  <LineWords source={said} />
</p>
