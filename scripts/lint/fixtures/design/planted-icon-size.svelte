<!--
  Planted mistakes for house/icon-size (scripts/lint/fixtures/expected.txt):
  an icon drawn off the icon scale (16, 20, 24) by its own class, by a class
  its box aims at its svg, and by a kit part's glyph size; beside each, the
  shape the rule must leave alone (a step, the box it fills, the size a kit
  part hands down, no size at all).
-->
<script lang="ts">
  import { IconFolder as Folder, IconFolder } from "#lib/icons.js";
</script>

<IconFolder class="size-3" />
<IconFolder class="size-icon-16" />
<Folder class="max-desk:size-4.5" />
<Folder class="size-icon-20 coarse:size-icon-24" />
<IconFolder class="size-(--btn-icon)" />
<IconFolder />
<span class="[&>svg]:size-5"><IconFolder /></span>
<span class="[&>svg]:size-full"><IconFolder /></span>
<span class="mark-box mark-size-4.5"><IconFolder /></span>
<span class="mark-box mark-size-icon-20"><IconFolder /></span>
<span class="mark-box [--mark-size:var(--spacing-space-3)]"><IconFolder /></span
>
<span class="mark-box [--btn-icon:var(--spacing-icon-24)]"><IconFolder /></span>
