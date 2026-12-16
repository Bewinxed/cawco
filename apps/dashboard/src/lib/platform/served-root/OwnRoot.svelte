<script lang="ts" generics="Props extends Record<string, unknown>">
  /**
   * A region the page draws as a root of its own and takes itself: the
   * server draws `component` in its box (ServedRoot), and the browser
   * hydrates the server's nodes where its owner hydrates (the group's
   * composer, in its pane's task: PaneHost); built afresh where the server
   * drew none (a region that comes after the page is up).
   *
   * `props` are read live: a getter on them is a prop that changes. The
   * server may draw from props still on their way (`served`), and none
   * (null) draws no box; the browser takes the region only while `live`.
   */
  import { type Component, getAllContexts, untrack } from "svelte";
  import ServedRoot from "./ServedRoot.svelte";
  import { claimIn, servedPrefix, takeRoot } from "./served-root";

  let {
    component,
    props,
    served,
    live = true,
    key,
    boxClass = "",
    hostClass = "contents",
    part,
    about,
    failed,
  }: {
    /** The region's root. */
    component: Component<Props>;
    /** Its props in the browser. */
    props: Props;
    /** Its props on the server, where they come later than the page or not at all: `props` where none. */
    served?: Promise<Props | null>;
    /** The browser takes it now: the server's box, or a new one, made live; none taken while false. */
    live?: boolean;
    /** The host's `data-slot`: what the page finds it by. */
    part?: string;
    /** The region's name on the page, one per page: its box's and its ids'. */
    key: string;
    /** The box's classes: `contents` where the region lays out as if it stood in place. */
    boxClass?: string;
    /**
     * The host's classes: `contents` unless the site asks for a box. A site
     * in a flex or grid parent over a large region asks for one: there
     * WebKit restyles a `contents` element's whole subtree on its next
     * restyle once the page's selection style has been read (Shell's rail).
     */
    hostClass?: string;
    /** What the region is called where it fails. */
    about: string;
    /** Hears a served region that did not hydrate (served-root `takeRoot`). */
    failed: (error: unknown, about: string) => void;
  } = $props();

  /** The contexts the region is made with: the ones it stands in, as the server rendered it with. */
  const context = getAllContexts();
  let host = $state<HTMLElement>();

  $effect(() => {
    const at = host;
    if (!(at && live)) {
      return;
    }
    return untrack(() => {
      const claimed = claimIn(at);
      const box =
        claimed ??
        at.appendChild(
          Object.assign(document.createElement("div"), {
            className: boxClass,
          })
        );
      const root = takeRoot(component, {
        about,
        box,
        context,
        failed,
        props,
        served: claimed !== null,
      });
      return () => {
        root.destroy();
        box.remove();
      };
    });
  });
</script>

<div bind:this={host} class={hostClass} data-slot={part}>
  <ServedRoot
    {boxClass}
    {component}
    {context}
    idPrefix={servedPrefix(key)}
    {key}
    props={served ?? props}
  />
</div>
