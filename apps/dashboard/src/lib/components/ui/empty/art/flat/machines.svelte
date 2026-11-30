<script lang="ts">
  /**
   * No machines yet: an empty rack, its three bays dark, its cable
   * loose with the plug in coral; drawn front on in flat tones, on the
   * shadow it casts. An empty state's picture (EmptyState `art`): its
   * faces in the art roles (theme.css, `art-*`), so it holds on both
   * schemes; what stands under it in `ui`, its one colour coral.
   */
  let { class: className }: { class?: string } = $props();
</script>

<svg aria-hidden="true" class={className} viewBox="0 0 240 160">
  <ellipse class="fill-ui" cx="112" cy="138" rx="74" ry="7" />
  <rect class="fill-art-side" x="62" y="34" width="100" height="104" rx="12" />
  <rect class="fill-art-face" x="62" y="30" width="100" height="104" rx="12" />
  <path
    class="fill-art-lit"
    d="M62 42 A12 12 0 0 1 74 30 H150 A12 12 0 0 1 162 42 Z"
  />
  <rect class="fill-art-recess" x="76" y="46" width="72" height="20" rx="5" />
  <rect class="fill-art-side" x="76" y="46" width="72" height="4" rx="2" />
  <rect class="fill-art-recess" x="76" y="74" width="72" height="20" rx="5" />
  <rect class="fill-art-side" x="76" y="74" width="72" height="4" rx="2" />
  <rect class="fill-art-recess" x="76" y="102" width="72" height="20" rx="5" />
  <rect class="fill-art-side" x="76" y="102" width="72" height="4" rx="2" />
  <path
    class="stroke-art-ink"
    d="M162 120 C 186 120, 196 132, 186 142 S 168 150, 176 152"
    fill="none"
    stroke-width="3"
    stroke-linecap="round"
  />
  <rect class="fill-accent" x="170" y="146" width="18" height="12" rx="3" />
  <rect
    class="fill-on-accent-wash"
    x="170"
    y="146"
    width="18"
    height="4"
    rx="2"
  />
</svg>
