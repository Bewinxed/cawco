<!--
  Planted mistakes for house/mark-colour (scripts/lint/fixtures/expected.txt):
  a retired numbered mark in a template and in an attribute, and a label's
  name built from parts in each; beside them a label named in full, which
  the rule leaves alone.
-->
<script lang="ts">
  let { hue, n }: { hue: string; n: number } = $props();
  const retired = `var(--color-mark-${n})`;
  const built = `var(--color-label-${hue})`;
</script>

<span style:--mark-bg={retired}></span>
<span style:--mark-bg={built}></span>
<span style:--mark-bg="var(--color-mark-{n})"></span>
<span style:--mark-bg="var(--color-label-{hue})"></span>
<span style:--mark-bg="var(--color-label-red)"></span>
