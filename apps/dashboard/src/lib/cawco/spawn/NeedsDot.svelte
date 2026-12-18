<script lang="ts">
  /**
   * The needs-you mark on a chip whose pick Start waits on: the Status dot
   * the kit's needs-you badge draws before its word (ui/badge `attn`), in
   * the chip's mark cell (design.css `mark-icon`), the words beside it
   * saying what is missing. After a press of Start it takes the danger ink
   * (`failed`), as its chip does.
   */
  let {
    failed = false,
    class: className = "",
  }: { failed?: boolean; class?: string } = $props();
</script>

<span
  aria-hidden="true"
  class={["mark-icon grid place-items-center", className]}
  data-slot="needs-dot"
>
  <span
    class="size-1.5 rounded-pill bg-needs data-failed:bg-danger"
    data-failed={failed || undefined}
  ></span>
</span>
