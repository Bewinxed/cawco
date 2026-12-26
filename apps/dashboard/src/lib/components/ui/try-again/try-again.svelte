<script lang="ts">
  /**
   * The way on beside a failure: the same again, or, where this page is too
   * old for its hub and its new build is there to load, Update now in its
   * place, as the connection band offers it (HubBand). Every Try again beside
   * something the hub failed is this one, so none offers a try that can't
   * help. While the new build isn't there yet the page reads on, and the try
   * stands.
   *
   * `reads`: the press asks the hub for data again, which such a page is
   * refused whatever failed the first time (hub-wire.svelte.ts `mustUpdate`).
   * Any other press (a save, a stop, a frame loaded again) can still go, and
   * gives way only where `said`, why it failed as shown beside it, is that
   * the page is out of date (hub-read.ts `updateMends`).
   */
  import { commonWords } from "@cawco/core/words/common";
  import { shellWords } from "@cawco/core/words/shell";
  import { Button, type ButtonProps } from "#lib/components/ui/button/index.js";
  import { updateMends } from "#lib/platform/hub-read.js";
  import { hubWire } from "#lib/platform/hub-wire.svelte.js";
  import { updateNow } from "#lib/platform/reload.svelte.js";

  let {
    reads,
    said,
    label = commonWords.tryAgain,
    ...rest
  }: Omit<ButtonProps, "children" | "href" | "ref"> &
    (
      | { reads: true; said?: string | null | undefined }
      | { reads?: boolean | undefined; said: string | null | undefined }
    ) = $props();

  /** Update now, over whatever the press was drawn with. */
  const UPDATE = {
    "aria-label": undefined,
    disabled: false,
    // A try that ends as the page learns it is out of date brought nothing: no check.
    failed: true,
    icon: undefined,
    label: shellWords.updateNow,
    onclick: updateNow,
    pending: false,
    pendingLabel: undefined,
    title: undefined,
  };
  const updates = $derived(
    reads ? hubWire.mustUpdate() : updateMends(said ?? "")
  );
</script>

<Button {...rest} {...updates ? UPDATE : { label }} />
