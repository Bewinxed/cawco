<script lang="ts">
  /**
   * A link to the web in words drawn outside markdown (a question's, a
   * decision page's), as a reply draws one: accent ink, underlined at rest,
   * opening beside the app.
   */
  import { Link } from "#lib/components/ui/link/index.js";

  let { href, label }: { href: string; label: string } = $props();
</script>

<Link {href} look="written" rel="noopener noreferrer" target="_blank"
  >{label}</Link
>
