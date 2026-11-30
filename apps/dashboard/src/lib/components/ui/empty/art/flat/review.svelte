<script lang="ts">
  /**
   * No tasks in review: an empty tray, a coral check clipped on its
   * lip; drawn front on in flat tones, on the shadow it casts. An empty
   * state's picture (EmptyState `art`): its faces in the art roles
   * (theme.css, `art-*`), so it holds on both schemes; what stands
   * under it in `ui`, its one colour coral.
   */
  let { class: className }: { class?: string } = $props();
</script>

<svg aria-hidden="true" class={className} viewBox="0 0 240 160">
  <ellipse class="fill-ui" cx="120" cy="128" rx="84" ry="7" />
  <path
    class="fill-art-side"
    d="M44 84 H196 L186 124 Q184 130 178 130 H62 Q56 130 54 124 Z"
  />
  <rect class="fill-art-recess" x="52" y="72" width="136" height="18" rx="6" />
  <path
    class="fill-art-face"
    d="M40 84 H200 L190 120 Q188 126 182 126 H58 Q52 126 50 120 Z"
  />
  <rect class="fill-art-lit" x="40" y="82" width="160" height="6" rx="3" />
  <rect class="fill-accent" x="104" y="70" width="32" height="40" rx="5" />
  <path
    class="stroke-on-accent"
    d="M112 92 L118 98 L129 84"
    fill="none"
    stroke-width="3"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>
