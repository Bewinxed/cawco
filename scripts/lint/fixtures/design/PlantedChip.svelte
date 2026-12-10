<script lang="ts">
  // house/one-chip's planted mistake (scripts/lint/design/one-chip.mjs): a
  // component named a chip that draws a Button, not the kit's chip.
  import { Button } from "#lib/components/ui/button/index.js";
</script>

<Button size="sm" variant="ghost">Online</Button>
