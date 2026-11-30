<!--
  Planted mistakes for house/skeleton-of-only (scripts/lint/fixtures/
  expected.txt): a loading placeholder placed by hand under the name
  Skeleton, alone and as a namespace's part.
-->
<script lang="ts">
  import Skeleton from "./planted-skeleton-part.svelte";

  const Kit = { Skeleton };
</script>

<Skeleton />
<Kit.Skeleton />
