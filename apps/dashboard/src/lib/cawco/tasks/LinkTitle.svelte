<script lang="ts">
  /**
   * A linked item's title as its row in TaskExternalLinks draws it, once
   * the hub has read it: two lines at most, faint where its read failed.
   */
  let { title, failed = false }: { title: string; failed?: boolean } = $props();
</script>

<span
  class="line-clamp-2 text-pretty wrap-anywhere"
  class:text-tx-2={failed}
  {title}>{title}</span
>
