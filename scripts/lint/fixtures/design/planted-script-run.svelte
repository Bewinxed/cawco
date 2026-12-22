<script lang="ts">
  let { ms }: { ms: number } = $props();
  const fades = (node: HTMLElement) => {
    node.animate([{ opacity: 0 }, { opacity: 1 }], ms);
  };
  const flies = (node: HTMLElement, from: DOMRect) => {
    const { left } = node.getBoundingClientRect();
    // CSS can't: it flies between two boxes read off the page.
    const run = node.animate(
      [{ translate: `${from.left - left}px` }, { translate: "0px" }],
      { duration: ms, delay: ms, fill: "backwards" }
    );
    run.onfinish = () => run.cancel();
  };
</script>

<div {@attach fades} {@attach (node) => flies(node, new DOMRect())}></div>
