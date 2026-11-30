<script lang="ts">
  /** A repository owner's avatar: a user's round, an organization's rounded square. */
  import type { GhRepo } from "@cawco/core/connections";

  let { who, size }: { who: GhRepo["owner"]; size: string } = $props();
</script>

<img
  alt=""
  class="{size} flex-none bg-ui object-cover data-[kind=org]:rounded-xs data-[kind=user]:rounded-pill"
  data-kind={who.kind}
  src={who.avatarUrl}
/>
