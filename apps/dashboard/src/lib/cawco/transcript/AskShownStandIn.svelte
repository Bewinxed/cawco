<script lang="ts">
  /**
   * A states file's held pictures (ask-shown.ts): what it wraps reads each
   * question's picture or clip from `files`, by its question's and its
   * option's place ("q0-o1"), never the hub. A story's decorator mounts it
   * (`shownAs`); the app never does.
   */
  import type { Snippet } from "svelte";
  import { fileAt } from "../views/openui/block-media";
  import { provideShownSource } from "./ask-shown";

  let {
    files,
    children,
  }: { files: Record<string, string>; children: Snippet } = $props();

  provideShownSource(({ question, option }) => {
    const key =
      option === undefined ? `q${question}` : `q${question}-o${option}`;
    const href = files[key];
    return href ? fileAt(href) : null;
  });
</script>

{@render children()}
