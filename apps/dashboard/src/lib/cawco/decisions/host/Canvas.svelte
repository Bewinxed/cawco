<!--
  A drawing: a canvas artifact of the session's, shown live in its well. Its
  host page in a frame (`/__cawco/canvas/<id>/?embed=1`, `<id>` the version
  the view's media draws: the canvas's newest), which runs its own
  overlay, joins the canvas's doc and draws it read-only (canvas-host
  host.tsx `EMBEDDED`); this page names the canvas to it as the panel would,
  in the page's theme. The frame is the drawing's own box at its real size:
  the canvas tells it its shape (canvas-host host.tsx `tellShape`,
  `CANVAS_EMBED_SIZE` with its size at zoom 1 and its view's margin), and
  the frame stands at that size, so the canvas fits its drawing at zoom 1,
  1 CSS px per px; its well hugs it and scrolls it sideways where it is
  wider (Well.svelte). Until the canvas has told it, its picture's bones
  hold the well. The frame takes no presses: Open to draw opens the canvas
  where a chip of it opens (the host's `openReference`, asked through the
  overlay's `cawco.open`), where it is drawn. One the hub no longer holds
  says so in words where it would stand; one its origin no longer serves
  (the proxy's own page in its frame) draws every frame's down state.
-->
<script lang="ts">
  import { type FrameSays, pageSaid } from "@cawco/core/page-wire";
  import { CANVAS_EMBED_SIZE } from "@cawco/core/stage";
  import { waitWords } from "@cawco/core/words/waits";
  import { Button } from "#lib/components/ui/button/index.js";
  import embedBones from "#lib/components/ui/skeleton/bones/decisions-embed.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { revealOn, revealOut } from "#lib/platform/arrives.js";
  import FrameDown from "../../preview/FrameDown.svelte";
  import { FrameAgain } from "../../preview/frame-again.svelte";
  import { type Down, downIn } from "../../preview/frame-down";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import { bridge, pieceName, previewSourceHere } from "./page.svelte.js";
  import Well from "./Well.svelte";

  let { props }: OpenUIRenderProps<{ artifact: unknown; caption?: unknown }> =
    $props();
  const id = $derived(String(props.artifact ?? ""));
  /** Where the view that holds it finds its media: the decision page's, or a parked card's (page.svelte.ts `PreviewSource`). */
  const source = previewSourceHere();
  const held = $derived(source.media(id));
  /** The canvas's own page, read-only: on the origin the view names, else the page's own, which serves its canvases too. */
  const address = $derived(
    held ? `${held.embed ?? `/__cawco/canvas/${held.id}/`}?embed=1` : ""
  );
  /** The origin its frame loads from: what this page says to it goes there alone. */
  const origin = $derived(new URL(address, location.href).origin);
  /** What the page calls it, on screen, to a reader and to its frame: never its artifact's name (page.svelte.ts `pieceName`). */
  const named = pieceName(() => props.caption, "canvas");
  let frame = $state<HTMLIFrameElement>();
  let opening = $state(false);
  let said = $state("");

  /** The canvas in front of a panel to draw on: where a chip of it opens (the host's `openReference`). */
  async function openToDraw() {
    opening = true;
    said = "";
    try {
      said = (await bridge()?.open(id)) ?? "";
    } finally {
      opening = false;
    }
  }

  /** Names the canvas to its frame, as the panel names the artifact it shows. */
  function hello() {
    frame?.contentWindow?.postMessage(
      {
        type: "cawco:hello",
        artifact: {
          id: held?.id ?? id,
          kind: "canvas",
          name: named(),
        },
        sync: `/__cawco/artifact/${held?.id ?? id}`,
        theme: source.scheme(),
      } satisfies FrameSays,
      origin
    );
  }

  // The frame follows the page's theme.
  $effect(() => {
    const now = source.scheme();
    frame?.contentWindow?.postMessage(
      { type: "cawco:theme", theme: now } satisfies FrameSays,
      origin
    );
  });

  /** The drawing's shape as its canvas told it: its size at zoom 1, its view's margin included, px. */
  let shape = $state<{ width: number; height: number } | null>(null);
  /** The frame stood unseen under the skeleton, so its showing is the skeleton's reveal. */
  let underSkeleton = false;
  /** The proxy's own page stands in its frame (`cawco:down`, frame-down.ts): nothing serves the canvas. */
  let down = $state<Down | null>(null);
  /** The load its frame holds told its drawing's shape. */
  let drawn = $state(false);
  /** Its page loaded afresh. */
  function load() {
    down = null;
    drawn = false;
    loads += 1;
    if (frame) {
      frame.src = address;
    }
  }
  /** How often its page was loaded afresh. */
  let loads = $state(0);
  const again = new FrameAgain({
    awaits: () =>
      held?.kind === "canvas" && !(drawn || down)
        ? `${loads} ${address}`
        : null,
    hop: () => down,
    load: (elsewhere) => {
      if (elsewhere) {
        // Its media taken again, its address where it is served now among them.
        dispatchEvent(new CustomEvent("cawco:revision", { cancelable: true }));
      }
      load();
    },
    origin: () => (address === "" ? null : origin),
    seen: () => true,
    stands: () => drawn && down === null,
  });
  $effect(() => {
    const heard = (event: MessageEvent) => {
      const failed = downIn(event, frame);
      if (failed) {
        down = failed;
        return;
      }
      const told = pageSaid(event.data);
      if (
        event.source === frame?.contentWindow &&
        told?.type === CANVAS_EMBED_SIZE &&
        told.width !== null
      ) {
        down = null;
        drawn = true;
        shape = { width: told.width, height: told.height };
      }
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  });
</script>

{#snippet open()}
  <Button
    data-open-draw
    disabled={opening}
    onclick={openToDraw}
    size="sm"
    variant="ghost">Open to draw</Button
  >
{/snippet}

<Well
  action={held?.kind === "canvas" ? open : undefined}
  caption={props.caption ? String(props.caption) : undefined}
  picture={held?.kind === "canvas" ? shape?.width : undefined}
  {said}
>
  {#if held?.kind === "canvas"}
    {#if again.down}
      <!-- Nothing serves the canvas: every frame's down state, in its place. -->
      <FrameDown
        class="w-full"
        hop={again.down}
        onretry={() => {
          again.afresh();
          load();
        }}
      />
    {:else if !shape}
      <div class="h-40 w-full" out:revealOut>
        <SkeletonOf
          label={waitWords.canvas}
          bones={embedBones}
          fill
          loading
          place="decisions:canvas"
        />
      </div>
    {/if}
    <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: load names the canvas to the frame's overlay. -->
    <!-- biome-ignore lint/security/useIframeSandbox: a page CawCo serves itself under /__cawco, which needs scripts and its own origin to run, and with both a sandbox holds nothing back. -->
    <iframe
      bind:this={frame}
      class={[
        "pointer-events-none block flex-none rounded-xs border-0 outline-1 -outline-offset-1 outline-image-edge",
        (!shape || down || again.down) && "absolute opacity-0",
      ]}
      onload={hello}
      src={address}
      style:block-size={shape ? `${shape.height}px` : undefined}
      style:inline-size={shape ? `${shape.width}px` : "100%"}
      tabindex="-1"
      title={named()}
      {@attach (node) => {
        if (!shape) {
          underSkeleton = true;
        } else if (underSkeleton) {
          underSkeleton = false;
          revealOn(node, "in");
        }
      }}
    ></iframe>
  {:else}
    <!-- One line in its well where the drawing would stand, never a slab of its size. -->
    <p data-slot="media-gone" class="type-meta w-full text-tx-2 wrap-anywhere">
      {held
        ? "This piece names an artifact that is not a canvas."
        : "The canvas this card showed is gone."}
    </p>
  {/if}
</Well>
