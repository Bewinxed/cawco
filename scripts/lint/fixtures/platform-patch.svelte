<script lang="ts">
  // What house/no-platform-patch must refuse in a component (expected.txt).
  let node = $state<HTMLElement>();

  $effect(() => {
    if (node) {
      node.animate = Element.prototype.animate;
    }
  });
</script>

<div bind:this={node}></div>
<button
  onclick={(event) => {
    event.currentTarget.focus = () => undefined;
  }}
  type="button">Planted</button
>
