<script lang="ts">
  /**
   * An attached file, drawn in the thumbnail row beside the pictures a turn
   * carried: the same 48px-high box, radius, hairline and focus ring as
   * `<Shot size="thumb">`, widened to hold the file's name. The sent turn's
   * tile and the thread gallery's; a draft's attachments are chips
   * (AttachmentChips), with the same face (doc-face.ts).
   *
   * A text (`content`) opens in the lightbox, which flies out of this box and
   * back into it (motion/share.svelte.ts). Any other file (`size`) says its
   * size: while it uploads, a ring in place of its glyph fills as it goes;
   * if the upload failed, "Couldn't upload", and a press tries again; once
   * the hub has it (`href`), a press opens it in the lightbox as what it is.
   */
  import { humanSize } from "@cawco/core/attachments";
  import { Button } from "#lib/components/ui/button/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { attachedFile } from "../files/attached-file";
  import { lightbox } from "../lightbox/lightbox-state.svelte";
  import { glyphOf, nameParts, sizeLine } from "./doc-face";
  import UploadRing from "./UploadRing.svelte";

  type Props =
    | { name: string; content: string }
    | {
        name: string;
        size: number;
        /** Where the hub keeps it (`/api/files/<sha256>`); a press opens it. */
        href?: string;
        /** How far its upload has gone, 0 to 1, while it uploads. */
        progress?: number;
        /** Why the upload failed, in the hub's words: a press calls `onretry`. */
        failed?: string;
        onretry?: () => void;
      };

  const props: Props = $props();
  const { name } = $derived(props);
  const file = $derived("content" in props ? undefined : props);

  const uid = $props.id();
  /** What the lightbox flies out of and back into (motion/share.svelte.ts). */
  const share = `doc:${uid}`;
  const openFile = (ref: string) =>
    lightbox.open({
      kind: "file",
      path: name,
      share,
      source: attachedFile(ref, name),
    });
  const Glyph = $derived(glyphOf(name));
  const parts = $derived(nameParts(name));
  const meta = $derived(
    "content" in props ? sizeLine(props.content) : humanSize(props.size)
  );
  const uploading = $derived(
    !!file && file.progress !== undefined && !file.failed && !file.href
  );
  const BOX = wellVariants({
    flush: true,
    class:
      "inline-flex items-center gap-items h-12 w-full max-w-64 ps-items pe-inset text-tx text-start motion-safe:transition-[background-color,transform] motion-safe:duration-(--duration-fast) motion-safe:ease-out",
  });
</script>

{#snippet face()}
  <span
    data-slot="glyph"
    aria-hidden="true"
    class="grid place-items-center flex-none text-tx-2"
  >
    {#if uploading}
      <UploadRing
        class="size-icon-16 m-inside"
        progress={file?.progress ?? 0}
      />
    {:else}
      <Glyph class="size-icon-16 m-inside" />
    {/if}
  </span>
  <span data-slot="text" class="flex flex-col min-w-0">
    <span data-slot="name" class="flex min-w-0 type-label whitespace-nowrap"
      >{#if parts.head}<span data-slot="head" class="min-w-0 truncate"
          >{parts.head}</span
        >{/if}<span class="flex-none">{parts.tail}</span></span
    >
    {#if file?.failed}
      <span
        data-slot="meta"
        data-doc-thumb-failed
        class="type-meta tabular-nums text-danger whitespace-nowrap"
        >Couldn't upload</span
      >
    {:else}
      <span
        data-slot="meta"
        class="type-meta tabular-nums text-tx-2 whitespace-nowrap">{meta}</span
      >
    {/if}
  </span>
{/snippet}

{#if "content" in props}
  <Button
    look="doc"
    data-slot="doc"
    aria-label={`Open ${name}`}
    data-share={share}
    onclick={() =>
      lightbox.open({ kind: "text", name, content: props.content, share })}
    title={name}
  >
    {@render face()}
  </Button>
{:else if file?.href}
  <Button
    look="doc"
    data-slot="doc"
    aria-label={`Open ${name}`}
    data-share={share}
    onclick={() => file?.href && openFile(file.href)}
    title={name}
  >
    {@render face()}
  </Button>
{:else if file?.failed}
  <Button
    look="doc"
    data-slot="doc"
    aria-label={`Couldn't upload ${name}: ${file.failed} Try again`}
    onclick={() => file?.onretry?.()}
    title={`${name}: ${file.failed}`}
  >
    {@render face()}
  </Button>
{:else if uploading}
  <span
    data-slot="doc"
    aria-busy="true"
    aria-label={`Uploading ${name}`}
    class={["cursor-default", BOX]}
    role="status"
    title={name}
  >
    {@render face()}
  </span>
{:else}
  <span data-slot="doc" class={["cursor-default", BOX]} title={name}
    >{@render face()}</span
  >
{/if}
