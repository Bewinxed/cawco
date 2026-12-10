<script lang="ts">
  // The class reader's reach (scripts/lint/design/classes.mjs): a component
  // that lays its `tone` prop on an element as classes, so a caller's value
  // for it is a class site in the caller (planted-class-reach.svelte), and
  // the default it falls back to is one here.
  let { tone = "gap-2" }: { tone?: string } = $props();
</script>

<span class={["flex", tone]}>x</span>
