<script lang="ts">
  // Planted: element.animate() in a component's script.
  const fade = (node: HTMLElement) => {
    node.animate([{ opacity: 0 }, { opacity: 1 }], 100);
  };
</script>

<div {@attach fade}></div>
