<script lang="ts">
  /**
   * The New Session form on its fixture fleet and hub, never the live hub:
   * `?scenario=new|project|folder|fork|continue` says what it opens on.
   */
  import NewSessionLive from "#lib/cawco/spawn/new-session-live.svelte";
  import { page } from "$app/state";
</script>

<NewSessionLive scenario={page.url.searchParams.get("scenario") ?? "new"} />
