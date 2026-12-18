<script lang="ts">
  /**
   * The kit's Toaster in a frame of its own (its states file's): its layer
   * held in a box that keeps it out of the top layer (`data-layer-frame`,
   * ui/top-layer) and holds its fixed box (`contain: layout`), so the toasts
   * stand in the frame, holding the toasts the mock sends it, each kept on screen. The
   * toaster takes its own id, so its toasts reach it alone. They go up
   * through the dashboard's one toast call, as the app's do.
   */
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { toast } from "#lib/platform/toasts.js";
  import Toaster from "./sonner.svelte";

  let {
    toasts,
    height,
  }: {
    /** Each toast's words, its line, its action, the status its tile
        says and an icon of what it is about, sent as the frame opens. */
    toasts: {
      words: string;
      line?: string;
      action?: string;
      status?: "success" | "error" | "warning" | "info";
      icon?: Component<SVGAttributes<SVGSVGElement>>;
    }[];
    /** The frame's height, px: room for the toasts. */
    height: number;
  } = $props();

  const id = $props.id();

  $effect(() => {
    const sent = toasts.map((one) =>
      (one.status ? toast[one.status] : toast)(one.words, {
        toasterId: id,
        duration: Number.POSITIVE_INFINITY,
        description: one.line,
        icon: one.icon,
        action: one.action
          ? { label: one.action, onClick: () => undefined }
          : undefined,
      })
    );
    return () => {
      for (const one of sent) {
        toast.dismiss(one);
      }
    };
  });
</script>

<div
  class="relative h-(--frame-h) w-sm max-w-full overflow-clip fold-flat contain-layout"
  data-layer-frame
  style:--frame-h={`${height}px`}
>
  <Toaster expand {id} position="bottom-right" visibleToasts={toasts.length} />
</div>
