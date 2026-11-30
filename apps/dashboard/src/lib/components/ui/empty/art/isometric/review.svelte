<script lang="ts">
  /**
   * No tasks in review: an empty tray, a coral check clipped on its
   * lip; drawn in isometric projection, standing on its floor. An empty
   * state's picture (EmptyState `art`): its faces in the art roles
   * (theme.css, `art-*`), so it holds on both schemes; what stands
   * under it in `ui`, its one colour coral.
   */
  let { class: className }: { class?: string } = $props();
</script>

<svg aria-hidden="true" class={className} viewBox="0 0 240 160">
  <polygon
    class="fill-ui"
    points="113.4,30.2 206.2,83.8 126.6,129.8 33.8,76.2"
  />
  <polygon
    class="fill-art-face"
    points="60.3,76.2 126.6,114.4 126.6,99.1 60.3,60.9"
  />
  <polygon
    class="fill-art-side"
    points="179.7,83.8 126.6,114.4 126.6,99.1 179.7,68.5"
  />
  <polygon
    class="fill-art-lit"
    points="113.4,30.2 179.7,68.5 126.6,99.1 60.3,60.9"
  />
  <polygon
    class="fill-art-recess"
    points="113.4,34.3 172.6,68.5 126.6,95.1 67.4,60.9"
  />
  <polygon
    class="fill-art-face"
    points="113.4,46.6 172.6,80.8 172.6,68.5 113.4,34.3"
  />
  <polygon
    class="fill-art-side"
    points="113.4,46.6 67.4,73.1 67.4,60.9 113.4,34.3"
  />
  <polygon
    class="fill-accent"
    points="84.6,83.8 102.3,94.0 102.3,71.1 84.6,60.9"
  />
  <path
    class="stroke-on-accent"
    d="M89.1 74.4 L92.8 80.9 L98.3 74.6"
    fill="none"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>
