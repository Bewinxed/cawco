<script lang="ts">
  /**
   * A session's attachments as Files lists them (FilesList): one row each,
   * its picture or its file's glyph in the lead column, its name over
   * "kind · who · age", and Show in conversation at its end. An image or a
   * text opens in the lightbox (`onopen`); a file downloads from its link.
   * Drawn with the rows it is given, so its skeleton is captured from it
   * (/dev/bones, `files-attachment-rows`).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronRight, IconDocument } from "#lib/icons.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import type { AttachmentRow } from "./files.svelte";

  let {
    files,
    onopen,
    onshow,
  }: {
    files: AttachmentRow[];
    /** An image or a text pressed: it opens from its row. */
    onopen: (file: AttachmentRow, from: HTMLElement) => void;
    /** Show in conversation pressed: the transcript goes to the message. */
    onshow: (file: AttachmentRow) => void;
  } = $props();
</script>

<ul class="relative pb-space-6">
  {#each files as file (file.id)}
    <!-- Every row stands on one grid with the heads: its mark
         centred in one 28px lead column, so every name starts on
         one text column; its Show in conversation at the row's
         end. -->
    <li
      class="group/row relative grid grid-cols-1 rounded-sm [&>*]:col-start-1 [&>*]:row-start-1"
      data-files-row
      data-bones-row
    >
      {#if file.open.kind === "file"}
        {#if file.open.href}
          <a
            class={menuItemVariants({
              class:
                "relative flex min-h-control-lg w-full items-center gap-space-3 ps-lead-pad pe-row-end text-start text-tx no-underline select-none focus-inset",
            })}
            data-menu-item
            download={file.name}
            href={file.open.href}
            title={file.name}
          >
            {@render attachmentFace(file)}
          </a>
        {:else}
          <!-- Its harness's copy names only the first characters
               of its hash: the hub can't serve it, so it is a
               plain row, and Show in conversation still finds
               where it was sent. -->
          <span
            class={menuItemVariants({
              class:
                "relative flex min-h-control-lg w-full cursor-default items-center gap-space-3 ps-lead-pad pe-row-end text-start text-tx no-underline select-none focus-inset",
            })}
            data-menu-item
            title={file.name}
          >
            {@render attachmentFace(file)}
          </span>
        {/if}
      {:else}
        <button
          class={menuItemVariants({
            class:
              "relative flex min-h-control-lg w-full items-center gap-space-3 ps-lead-pad pe-row-end text-start text-tx no-underline select-none focus-inset",
          })}
          data-menu-item
          onclick={(event) => onopen(file, event.currentTarget)}
          title={file.name}
          type="button"
        >
          {@render attachmentFace(file)}
        </button>
      {/if}
      <!-- Show in conversation: the kit's ghost icon button at the
           row's end, shown on the row's hover and focus, and always
           under a finger. -->
      <Button
        aria-label="Show {file.name} in conversation"
        class="relative me-space-1 self-center justify-self-end"
        data-files-show
        icon={IconChevronRight}
        onclick={() => onshow(file)}
        reveal="row-reach"
        size="icon-xs"
        title="Show in conversation"
        tone="muted"
        variant="ghost"
      />
    </li>
  {/each}
</ul>

{#snippet attachmentFace(file: AttachmentRow)}
  <span
    class="grid size-row-compact flex-none place-items-center overflow-clip text-tx-2"
    data-box
  >
    {#if file.picture}
      <img
        alt=""
        class={wellVariants({
          flush: true,
          class:
            "size-row-compact max-w-none rounded-sm object-cover -outline-offset-1 outline-1 outline-image-edge",
        })}
        decoding="async"
        loading="lazy"
        src={file.picture}
      />
    {:else}
      <IconDocument aria-hidden="true" class="size-icon-16" />
    {/if}
  </span>
  <span class="flex min-w-0 flex-auto flex-col">
    <span class="type-label min-w-0 truncate">{file.name}</span>
    <Facts class="min-w-0" line="one">
      <span>{file.kind}</span>
      <span>{file.who}</span>
      {#if file.at !== null}<span class="num">{formatAgeShort(file.at)}</span
        >{/if}
    </Facts>
  </span>
{/snippet}
