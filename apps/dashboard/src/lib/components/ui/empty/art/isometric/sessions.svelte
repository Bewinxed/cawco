<script lang="ts">
  /**
   * No sessions running: a blank terminal window, its coral cursor
   * waiting; drawn in isometric projection, standing on its floor. An
   * empty state's picture (EmptyState `art`): its faces in the art
   * roles (theme.css, `art-*`), so it holds on both schemes; what
   * stands under it in `ui`, its one colour coral.
   */
  let { class: className }: { class?: string } = $props();
</script>

<svg aria-hidden="true" class={className} viewBox="0 0 240 160">
  <polygon
    class="fill-ui"
    points="93.5,64.7 195.1,123.4 146.5,151.4 44.9,92.8"
  />
  <polygon
    class="fill-art-face"
    points="79.1,88.3 154.3,131.7 154.3,57.7 79.1,14.3"
  />
  <polygon
    class="fill-art-side"
    points="164.2,125.9 154.3,131.7 154.3,57.7 164.2,51.9"
  />
  <polygon
    class="fill-art-lit"
    points="89.1,8.6 164.2,51.9 154.3,57.7 79.1,14.3"
  />
  <polygon
    class="fill-art-side"
    points="79.1,28.3 154.3,71.7 154.3,70.4 79.1,27.1"
  />
  <ellipse class="fill-art-recess" cx="85.7" cy="25.0" rx="2.6" ry="2.9" />
  <ellipse class="fill-art-recess" cx="92.8" cy="29.1" rx="2.6" ry="2.9" />
  <ellipse class="fill-art-recess" cx="99.9" cy="33.2" rx="2.6" ry="2.9" />
  <polygon
    class="fill-art-recess"
    points="83.5,85.7 149.8,124.0 149.8,74.3 83.5,36.0"
  />
  <polygon
    class="fill-accent"
    points="89.1,57.0 97.9,62.1 97.9,49.4 89.1,44.3"
  />
</svg>
