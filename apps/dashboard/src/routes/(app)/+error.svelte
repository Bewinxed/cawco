<script lang="ts">
  import { shellWords } from "@cawco/core/words/shell";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { hubWire } from "#lib/platform/hub-wire.svelte.js";
  import { updateNow } from "#lib/platform/reload.svelte.js";
  /**
   * Any route that fails, or any path nothing answers, lands here inside the
   * shell: the rail stays, and one action goes back to the sessions, or,
   * where the page is too old to read what the route needs, updates it.
   */
  import { page } from "$app/state";

  const missing = $derived(page.status === 404);
</script>

<svelte:head
  ><title>
    {missing ? shellWords.pageNotFound : shellWords.somethingWentWrong}
  </title></svelte:head
>

<div class="min-w-0 flex-auto overflow-y-auto fold-room-0 px-inset">
  <EmptyState
    kind="failed"
    scene={missing ? "page-missing" : "page-failed"}
    line={missing
      ? `Nothing is at ${page.url.pathname}.`
      : `${page.error?.message}`}
    primary={hubWire.mustUpdate() && !missing
      ? { label: shellWords.updateNow, onclick: updateNow }
      : { href: "/session", label: "Go to sessions" }}
    title={missing ? shellWords.pageNotFound : shellWords.somethingWentWrong}
  />
</div>
