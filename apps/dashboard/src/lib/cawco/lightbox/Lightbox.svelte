<script lang="ts">
  import { fileExtension, fileKind } from "@cawco/core/file-kinds";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { Dialog as DialogPrimitive } from "bits-ui";
  import type PhotoSwipe from "photoswipe";
  import { onDestroy, tick, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import { fileName } from "#lib/components/features/diff-language.js";
  import OutputBlock from "#lib/components/features/tool-cards/OutputBlock.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { CopyButton } from "#lib/components/ui/copy-button/index.js";
  import DialogRoot from "#lib/components/ui/dialog/dialog.svelte";
  import { dialogTrayVariants } from "#lib/components/ui/dialog/dialog-content.svelte";
  import DialogOverlay from "#lib/components/ui/dialog/dialog-overlay.svelte";
  import DialogPresence from "#lib/components/ui/dialog/dialog-presence.svelte";
  import { pressable } from "#lib/components/ui/floating-presence.js";
  /**
   * What a thumbnail opens into, one entry point (lightbox-state) for both
   * kinds of attachment.
   *
   * Pictures open in the house's PhotoSwipe (photoswipe.ts), loaded the
   * first time one is opened: the picture zooms out of the thumbnail that
   * was clicked and back into it on close, and the pictures of one message
   * are one gallery to swipe through.
   *
   * A pasted document opens in a dialog on the same scrim. The thumb's box
   * grows into the sheet (motion/share.svelte.ts, `grow` from the header it
   * becomes) and the sheet shrinks back into the thumb as it fades on close
   * (`closeInto`), with the scrim fading under both. Markdown reads as a
   * turn does, JSON pretty-printed, anything else in the transcript's code
   * well. A file opens in the same sheet, drawn by the file viewer
   * (files/viewer/FileBody), with its Download.
   */
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { topLayer } from "#lib/components/ui/top-layer.js";
  import { IconClose, IconDownload } from "#lib/icons.js";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import {
    cameBack,
    closeInto,
    land,
  } from "#lib/platform/motion/share.svelte.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";
  import { hold } from "#lib/platform/page-marks.js";
  import RegionBoundary from "../RegionBoundary.svelte";
  import { type LightboxView, lightbox } from "./lightbox-state.svelte";
  import { describeShots, loadPhotoSwipe, slideOf } from "./photoswipe";

  onDestroy(lightbox.close);

  // ── Pictures ────────────────────────────────────────────────────────────

  let gallery: PhotoSwipe | undefined;

  async function showPictures(
    view: Extract<LightboxView, { kind: "image" }>
  ): Promise<void> {
    const photoSwipe = await loadPhotoSwipe();
    // Closed again while PhotoSwipe was on its way.
    if (lightbox.current !== view) {
      return;
    }
    const opened = photoSwipe({
      dataSource: view.shots.map(slideOf),
      index: view.index,
    });
    describeShots(opened, view.shots);
    // Open from its init, which puts its root into the body, until it takes
    // the root out on destroy: said on the root for the screen's edges
    // (ScreenEdges, page-marks).
    let shown: (() => void) | undefined;
    opened.on("destroy", () => {
      shown?.();
      gallery = undefined;
      if (lightbox.current === view) {
        lightbox.close();
      }
    });
    gallery = opened;
    opened.init();
    shown = hold("root", "data-scrim", "lightbox");
  }

  $effect(() => {
    const view = lightbox.current;
    if (view?.kind === "image") {
      showPictures(view);
    } else {
      // Closed from outside (the preview sheet's Escape): it zooms home.
      gallery?.close();
    }
  });

  // ── Documents ───────────────────────────────────────────────────────────

  const doc = $derived(
    lightbox.current && lightbox.current.kind !== "image"
      ? lightbox.current
      : null
  );
  let sheet = $state<HTMLElement>();
  let leaving = $state(false);
  /** It goes with no thumb to go back into: it fades where it is. */
  let fades = $state(false);
  const dialogTray = dialogTrayVariants();

  /** The JSON as its structure reads; a file that does not parse, as sent. */
  function pretty(content: string): string {
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }

  /** The DocThumb this document opened from, where it is drawn now. */
  function thumb(key: string | undefined): HTMLElement | null {
    const source = key
      ? document.querySelector<HTMLElement>(`[data-share="${CSS.escape(key)}"]`)
      : null;
    if (!source) {
      return null;
    }
    const { bottom, top, width } = source.getBoundingClientRect();
    return width > 0 && bottom > 0 && top < innerHeight ? source : null;
  }

  /**
   * A press beside the sheet closes it. The dialog's own box fills the
   * screen round the sheet, so bits-ui reads no press as outside it.
   */
  const pressedBeside: Attachment<HTMLElement> = (box) =>
    on(box, "pointerdown", (event) => {
      if (event.target === box && event.button === 0) {
        dismiss();
      }
    });

  function dismiss(): void {
    const going = doc;
    if (leaving || !going || !sheet) {
      return;
    }
    // Back into the thumb it came from; a thumb scrolled away has nowhere to
    // return to, and the sheet fades where it is.
    const source = thumb(doc.share);
    let exit: Promise<unknown> | undefined;
    if (source) {
      exit = closeInto(sheet, source, dur("--duration-base"))?.finished;
    } else if (motionOk.current) {
      const fading = sheet;
      fades = true;
      exit = tick().then(() => styleRan(fading));
    }
    if (!exit) {
      lightbox.close();
      return;
    }
    leaving = true;
    const left = () => {
      // Another opened while it left stands, its flight called off.
      if (lightbox.current === going) {
        leaving = false;
        fades = false;
        lightbox.close();
      }
    };
    exit.then(left, left);
  }

  // Opened again while the last one leaves: the sheet is that one's, back
  // from where it is drawn.
  let shown = untrack(() => doc);
  $effect.pre(() => {
    const next = doc;
    untrack(() => {
      if (leaving && next && next !== shown) {
        leaving = false;
        fades = false;
        if (sheet) {
          cameBack(sheet);
        }
      }
      shown = next;
    });
  });
</script>

<DialogRoot
  onOpenChange={(open) => {
    if (!open) {
      dismiss();
    }
  }}
  open={doc !== null}
>
  <DialogPresence>
    <DialogOverlay {leaving} />
    <!-- Drawn through `child`: bits-ui then holds the body's lock only while
         it is open, and clears it at once (floating-presence). -->
    <DialogPrimitive.Content
      preventOverflowTextSelection={false}
      class="pointer-events-none fixed inset-0 z-(--layer-float) flex items-center justify-center p-inset outline-off"
      onEscapeKeydown={(event) => {
        event.preventDefault();
        dismiss();
      }}
      restoreScrollDelay={0}
    >
      {#snippet child({ props, open })}
        <div
          {...props}
          style:pointer-events={pressable(open && !leaving)}
          {@attach topLayer}
          {@attach pressedBeside}
        >
          {@render docView()}
        </div>
      {/snippet}
    </DialogPrimitive.Content>
  </DialogPresence>
</DialogRoot>

{#snippet docView()}
  {#if doc}
    {const name = $derived(doc.kind === "file" ? fileName(doc.path) : doc.name)}
    {const extension = $derived(fileExtension(name))}
    <!-- The kit dialog's recess tray holding its raised body (DESIGN.md,
         Dialog: concentric 18px and 12px corners), the tray the box the
         thumb grows into and shrinks back to. -->
    <div
      class={dialogTray.tray({
        class:
          "pointer-events-auto flex w-full phone:max-w-safe-240 flex-col data-fades:animate-fade-out",
      })}
      bind:this={sheet}
      data-fades={fades || undefined}
      {@attach land(() => doc.share, {
        mode: "grow",
        anchor: '[data-slot="doc-head"]',
        ms: dur("--duration-slow"),
      })}
    >
      <div
        class={dialogTray.body({
          class: "flex min-h-0 flex-col gap-items text-tx",
        })}
      >
        <header
          data-slot="doc-head"
          class="flex items-center gap-inside -me-items -mt-items"
        >
          <DialogPrimitive.Title class="min-w-0 flex-1 truncate type-label"
            >{name}</DialogPrimitive.Title
          >
          {#if doc.kind === "file"}
            <Button
              aria-label={fileCardWords.download}
              class="hitbox pointer-coarse:hitbox:touch-area"
              download={name}
              href={doc.source.file.href}
              icon={IconDownload}
              size="icon"
              title={fileCardWords.download}
              variant="ghost"
            />
          {:else}
            <CopyButton
              aria-label={`Copy ${name}`}
              class="hitbox pointer-coarse:hitbox:touch-area"
              size="icon"
              text={doc.content}
            />
          {/if}
          <Tip keys="Esc" label="Close document">
            {#snippet children(tip)}
              <Button
                {...tip}
                aria-label="Close document"
                class="hitbox pointer-coarse:hitbox:touch-area"
                onclick={dismiss}
                size="icon"
                variant="ghost"
              >
                <IconClose />
              </Button>
            {/snippet}
          </Tip>
        </header>
        {#if doc.kind === "file"}
          <!-- As tall as the sheet goes: a page, a grid and a slide take the
               room they are given. -->
          <div
            class="flex h-dvh min-h-0 flex-col overflow-hidden rounded-sm fold-flat"
            data-slot="doc-file"
          >
            <RegionBoundary part="files"
              ><svelte:boundary>
                {const Body = $derived(
                  (await import("../files/viewer/FileBody.svelte")).default
                )}
                <Body
                  kind={fileKind(doc.path)}
                  path={doc.path}
                  source={doc.source}
                />
                {#snippet pending()}{/snippet}
              </svelte:boundary></RegionBoundary
            >
          </div>
        {:else}
          <div data-slot="doc-body" class="min-h-0 overflow-auto fold-room-0">
            {#if extension === "md" || extension === "markdown"}
              <!-- The markdown loads when a document needs it: an artifact's own
               tab mounts the lightbox and seldom opens a document. -->
              <RegionBoundary part="files"
                ><svelte:boundary>
                  {const Body = $derived(
                    (await import("../MessageBody.svelte")).default
                  )}
                  <Body source={doc.content} />
                  {#snippet pending()}{/snippet}
                </svelte:boundary></RegionBoundary
              >
            {:else if extension === "json"}
              <OutputBlock language="json" text={pretty(doc.content)} />
            {:else}
              <OutputBlock language={extension} text={doc.content} />
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
{/snippet}
