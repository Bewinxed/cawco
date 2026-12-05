<script lang="ts" generics="Props extends Record<string, unknown>">
  /**
   * A region the page draws as a root of its own and takes itself: the
   * server draws `component` in its box (ServedRoot), and the browser
   * hydrates the server's nodes in a task after the page's own hydration,
   * with the page's first answers held (`firstRender.keep`) so it draws
   * what the server drew it with; built afresh where the server drew none
   * (a region that comes after the page is up). So the page's hydration and
   * the region's are two tasks, and a click on the region between them is
   * held and pressed again once it is live (served-root.ts).
   *
   * `props` are read live: a getter on them is a prop that changes. The
   * server may draw from props still on their way (`served`), and none
   * (null) draws no box; the browser takes the region only while `live`.
   */
  import { type Component, flushSync, getAllContexts, untrack } from "svelte";
  import { firstRender } from "../first-render.svelte";
  import ServedRoot from "./ServedRoot.svelte";
  import {
    claimIn,
    servedPrefix,
    type TakenRoot,
    takeRoot,
  } from "./served-root";

  let {
    component,
    props,
    served,
    live = true,
    key,
    boxClass = "",
    part,
    streamed = false,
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
    /** Painted as its HTML arrives, not once it is whole (served-root `servedBox`). */
    streamed?: boolean;
    /** The region's name on the page, one per page: its box's and its ids'. */
    key: string;
    /** The box's classes: `contents` where the region lays out as if it stood in place. */
    boxClass?: string;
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
      let root: TakenRoot | null = null;
      const take = () => {
        root = takeRoot(component, {
          about,
          box,
          context,
          failed,
          props,
          served: claimed !== null,
        });
      };
      let task: ReturnType<typeof setTimeout> | undefined;
      let release = (): void => undefined;
      if (claimed) {
        release = firstRender.keep();
        task = setTimeout(() => {
          take();
          flushSync();
          release();
        });
      } else {
        take();
      }
      return () => {
        clearTimeout(task);
        release();
        root?.destroy();
        box.remove();
      };
    });
  });
</script>

<div bind:this={host} class="contents" data-slot={part}>
  <ServedRoot
    {boxClass}
    {component}
    {context}
    idPrefix={servedPrefix(key)}
    {key}
    props={served ?? props}
    {streamed}
  />
</div>
