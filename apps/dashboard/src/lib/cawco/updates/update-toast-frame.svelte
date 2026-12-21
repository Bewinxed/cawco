<script lang="ts">
  /**
   * The update toast in a frame of its own (its states file's): the app's
   * own toast, put up by the app's own call (`offer`), in a toaster held in
   * the frame (ui/sonner sonner-frame.svelte says how).
   */
  import { Toaster } from "#lib/components/ui/sonner/index.js";
  import { toast } from "#lib/platform/toasts.js";
  import { releaseNotes } from "./model";
  import { offer, UPDATE_TOAST } from "./update-toast.svelte";

  let { version, notes }: { version?: string; notes?: string } = $props();

  const id = $props.id();

  $effect(() => {
    offer(5, version ? { version, notes: releaseNotes(notes) } : null, id);
    return () => {
      toast.dismiss(UPDATE_TOAST);
    };
  });
</script>

<div
  class="relative h-120 w-full overflow-clip fold-flat contain-layout"
  data-layer-frame
>
  <Toaster expand {id} position="bottom-right" />
</div>
