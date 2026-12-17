<script lang="ts">
  /**
   * The sidebar as a person leaves it scrolled to its end: the real Shell's
   * (sidebar-part.svelte), its lists scrolled down once they are drawn, so
   * the frame shows one section ending and the next two.
   */
  import SidebarPart from "../parts/sidebar-part.svelte";

  /** Scrolls the sidebar's lists to their end as they grow, until they stand still. */
  const scrolled = (node: HTMLElement) => {
    const settle = new MutationObserver(() => {
      for (const list of node.querySelectorAll<HTMLElement>(
        '[data-slot="sidebar-content"]'
      )) {
        list.scrollTop = list.scrollHeight;
      }
    });
    settle.observe(node, { childList: true, subtree: true });
    return () => settle.disconnect();
  };
</script>

<div class="contents" {@attach scrolled}><SidebarPart /></div>
