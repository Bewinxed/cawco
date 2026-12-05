<script lang="ts" generics="Props extends Record<string, unknown>">
  /**
   * A region drawn by the server as a root of its own (served-root.ts): on
   * the server, `component` rendered with `props`, the `context` given and
   * `idPrefix`, in a box of `boxClass` named `key`; in the browser, nothing
   * written, the server's box kept as it came for its owner to take
   * (`claimServed`, `claimIn`, `takeRoot`), or `still`: never taken, drawn
   * by the server alone (`drawsStill`). Props still on their way are
   * waited for; none (null) draws no box. `rendered` hears the server's
   * render end, drawn or failed. The region's `<svelte:head>` goes into the
   * page's head, where its hydration finds it.
   */
  import { type Component, getAllContexts } from "svelte";
  import { servedBox, serverContext, UNWRITTEN } from "./served-root";
  import { serverRender } from "./server-render";

  const {
    component,
    props,
    key,
    boxClass = "",
    context = getAllContexts(),
    idPrefix,
    rendered,
    still = false,
    streamed = false,
  }: {
    boxClass?: string;
    component: Component<Props>;
    context?: Map<unknown, unknown>;
    idPrefix?: string;
    key: string;
    props: Props | Promise<Props | null>;
    rendered?: () => void;
    /** Never taken in the browser: drawn by the server alone. */
    still?: boolean;
    /** Painted as its HTML arrives, not once it is whole (served-root `servedBox`). */
    streamed?: boolean;
  } = $props();

  async function serve(): Promise<{ body: string; head: string } | null> {
    try {
      const given = await props;
      return given && serverRender
        ? await serverRender(component, {
            context: serverContext(context, still),
            idPrefix,
            props: given,
          })
        : null;
    } finally {
      rendered?.();
    }
  }

  const served = serverRender ? await serve() : null;
  const head = served ? served.head : UNWRITTEN;
  const box = served
    ? servedBox(key, boxClass, served.body, streamed)
    : UNWRITTEN;
</script>

<svelte:head>
  <!-- svelte-ignore hydration_html_changed -->
  {@html head}
</svelte:head>
<!-- svelte-ignore hydration_html_changed -->
{@html box}
