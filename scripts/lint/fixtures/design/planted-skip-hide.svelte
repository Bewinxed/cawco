<script lang="ts">
  let away = $state(false);
</script>

<div
  data-away={away || undefined}
  class="absolute inset-0 data-away:pointer-events-none data-away:invisible data-away:content-visibility-hidden"
></div>
<div
  data-away={away || undefined}
  class="absolute inset-0 data-away:clipped-away data-away:content-visibility-hidden hover:pointer-events-none"
></div>
