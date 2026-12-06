<script lang="ts" module>
  /**
   * A list's highlight host as the server draws it: its shadow root (the
   * `<slot>` its rows are drawn through), declared in the page's HTML, so
   * the browser parses the list into it from the start. Attached as the
   * page hydrated (`highlight`, `rootOf`), the shadow root took every row
   * out of the layout and laid it out again through the slot: 2,444 boxes,
   * 28-37ms of a session page's first frame after hydration at 1x.
   *
   * The list's first child. The parser takes the template into the shadow
   * root, and hydration finds nothing between the block's marks. A list
   * made on the page (no parser) holds the template inert for the moment
   * between its mount and its highlight's, which lets it go and attaches
   * the root itself.
   */
  const SERVED_ROOT =
    '<template shadowrootmode="open"><slot></slot></template>';
</script>

{@html SERVED_ROOT}
