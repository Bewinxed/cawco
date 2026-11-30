<script lang="ts">
  /**
   * No sessions running: a blank terminal window, its coral cursor
   * waiting; drawn front on in flat tones, on the shadow it casts. An
   * empty state's picture (EmptyState `art`): its faces in the art
   * roles (theme.css, `art-*`), so it holds on both schemes; what
   * stands under it in `ui`, its one colour coral.
   */
  let { class: className }: { class?: string } = $props();
</script>

<svg aria-hidden="true" class={className} viewBox="0 0 240 160">
  <ellipse class="fill-ui" cx="120" cy="140" rx="80" ry="7" />
  <rect class="fill-art-side" x="44" y="26" width="152" height="108" rx="12" />
  <rect class="fill-art-face" x="44" y="22" width="152" height="108" rx="12" />
  <rect class="fill-art-lit" x="44" y="22" width="152" height="22" rx="12" />
  <rect class="fill-art-face" x="44" y="36" width="152" height="10" rx="0" />
  <circle class="fill-art-recess" cx="60" cy="33" r="4" />
  <circle class="fill-art-recess" cx="73" cy="33" r="4" />
  <circle class="fill-art-recess" cx="86" cy="33" r="4" />
  <rect class="fill-art-recess" x="56" y="52" width="128" height="66" rx="6" />
  <rect class="fill-accent" x="66" y="62" width="12" height="16" rx="2" />
</svg>
