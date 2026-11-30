<script lang="ts">
  /**
   * No machines yet: an empty rack, its three bays dark, its cable
   * loose with the plug in coral; drawn in isometric projection,
   * standing on its floor. An empty state's picture (EmptyState `art`):
   * its faces in the art roles (theme.css, `art-*`), so it holds on
   * both schemes; what stands under it in `ui`, its one colour coral.
   */
  let { class: className }: { class?: string } = $props();
</script>

<svg aria-hidden="true" class={className} viewBox="0 0 240 160">
  <polygon
    class="fill-ui"
    points="114.5,58.3 202.9,109.3 125.5,154.0 37.1,103.0"
  />
  <polygon
    class="fill-art-face"
    points="88.0,91.5 136.6,119.6 136.6,50.7 88.0,22.6"
  />
  <polygon
    class="fill-art-side"
    points="165.3,103.0 136.6,119.6 136.6,50.7 165.3,34.1"
  />
  <polygon
    class="fill-art-lit"
    points="116.7,6.0 165.3,34.1 136.6,50.7 88.0,22.6"
  />
  <polygon
    class="fill-art-recess"
    points="93.5,44.9 131.0,66.6 131.0,52.6 93.5,30.9"
  />
  <polygon
    class="fill-art-side"
    points="93.5,30.9 131.0,52.6 131.0,54.6 93.5,32.9"
  />
  <polygon
    class="fill-art-recess"
    points="93.5,65.3 131.0,87.0 131.0,73.0 93.5,51.3"
  />
  <polygon
    class="fill-art-side"
    points="93.5,51.3 131.0,73.0 131.0,75.0 93.5,53.3"
  />
  <polygon
    class="fill-art-recess"
    points="93.5,85.7 131.0,107.4 131.0,93.4 93.5,71.7"
  />
  <polygon
    class="fill-art-side"
    points="93.5,71.7 131.0,93.4 131.0,95.4 93.5,73.7"
  />
  <path
    class="stroke-art-ink"
    d="M153.1 106.2 C173.0 121.5 147.6 141.2 125.5 140.0"
    fill="none"
    stroke-width="2.5"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <polygon
    class="fill-accent"
    points="109.0,136.8 122.2,144.4 122.2,135.8 109.0,128.1"
  />
  <polygon
    class="fill-accent"
    points="131.0,139.3 122.2,144.4 122.2,135.8 131.0,130.7"
  />
  <polygon
    class="fill-accent"
    points="117.8,123.0 131.0,130.7 122.2,135.8 109.0,128.1"
  />
  <polygon
    class="fill-on-accent-wash"
    points="131.0,139.3 122.2,144.4 122.2,135.8 131.0,130.7"
  />
</svg>
