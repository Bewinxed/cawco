<script lang="ts">
  /**
   * Every canvas on screen (stage.svelte.ts), each a fixed layer over the
   * slot it stands in, holding the canvas's one iframe. Over the composer
   * its top edge is our chrome, a 44px band (the page's rail stands under
   * it): the grab in its middle (the drawer's grabber, laid flat) resizes
   * its height, and a resize handle at each top corner (the typical corner
   * grip) resizes its width, both sides at once, and its height. The
   * handles are cut to the grown shape with the canvas, so they come in as
   * it grows. The page's words come here: ready, the picture drawn, its
   * doc's link to the hub and its count, kept on its stage, and the rail's
   * Dock, Undock, Done and Remove, which go to whoever holds the slot it
   * stands in. A canvas nothing serves (the proxy's own page in its frame)
   * draws every frame's down state over it.
   */
  import { pageSaid } from "@cawco/core/page-wire";
  import {
    PAGE_TOUCHED_MESSAGE,
    PREVIEW_LOCKED_MESSAGE,
  } from "@cawco/core/preview/routes";
  import { commonWords } from "@cawco/core/words/common";
  import { waitWords } from "@cawco/core/words/waits";
  import { Portal } from "bits-ui";
  import { onMount, untrack } from "svelte";
  import {
    Alert,
    AlertAction,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { framePressed } from "#lib/components/ui/frame-press.svelte.js";
  import pageBones from "#lib/components/ui/skeleton/bones/files-panel-page.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { theme } from "#lib/theme.svelte.js";
  import {
    downStatesAhead,
    downStatesModule,
  } from "../preview/down-states-module";
  import { downIn } from "../preview/frame-down";
  import { previewShortcut, SHORTCUT_MESSAGE } from "../preview/wire";
  import { heardInput } from "../reload.svelte";
  import { runShellShortcut } from "../shell-shortcut";
  import CanvasGrip from "./CanvasGrip.svelte";
  import { type Handle, slotSizes, stages, startStages } from "./stage.svelte";

  const claim = claimPrimary();
  /** The first stage the hub refused: its Try again is the act, each refused stage carrying the same one. */
  const firstRefused = $derived(
    [...stages.values()].find((stage) => stage.unreached)?.id
  );

  // The page moving under a stage keeps placing it, while this layer stands.
  onMount(startStages);

  // A canvas stands: what is drawn once its page is lost comes while the hub still answers.
  const standing = $derived(stages.size > 0);
  $effect(() => {
    if (standing) {
      return downStatesAhead();
    }
  });

  /** The handles over the composer: the top grab, then each top corner's grip. */
  const HANDLES: Handle[] = ["top", "top-left", "top-right"];

  function receive(event: MessageEvent): void {
    // A canvas's own frame, from its own preview origin: nothing else is heard.
    const stage = [...stages.values()].find(
      (one) => one.frame?.contentWindow === event.source
    );
    // The proxy's own page in its frame, from whatever origin answered it (preview/frame-down.ts).
    const down = downIn(event, stage?.frame);
    if (stage && down) {
      stage.down = down;
      return;
    }
    const type = event.data?.type;
    if (!stage || event.origin !== stage.origin || typeof type !== "string") {
      return;
    }
    const actions = stage.at ? stage.actions[stage.at] : undefined;
    // Anything the page posts is a sign of its life to what waits on it.
    stage.heard();
    // What the canvas's own page says (core page-wire `PageSays`).
    const said = pageSaid(event.data);
    if (said?.type === "cawco:pictured") {
      stage.pictured?.();
      return;
    }
    if (said?.type === "cawco:drawn") {
      stage.heardDrawn(said.count);
      return;
    }
    if (said?.type === "cawco:dock") {
      actions?.dock?.();
      return;
    }
    if (said?.type === "cawco:undock") {
      actions?.undock?.();
      return;
    }
    if (said?.type === "cawco:done") {
      actions?.done?.();
      return;
    }
    if (said?.type === "cawco:remove") {
      actions?.remove?.();
      return;
    }
    // A held stroke snapped to its shape, for the app that plays its selection tick.
    if (said?.type === "cawco:snap") {
      window.parent.postMessage(event.data, location.origin);
      return;
    }
    switch (type) {
      case PAGE_TOUCHED_MESSAGE:
        heardInput();
        break;
      case "cawco:press":
        framePressed();
        break;
      case "cawco:ready":
        stage.connected = true;
        stage.admitted();
        stage.changed();
        break;
      // Host mode: the canvas's pass lapsed, and it enters again.
      case PREVIEW_LOCKED_MESSAGE:
        stage.turnedAway();
        break;
      // Whether the page's doc reached the hub, and how much it holds: what a send waits on.
      case "cawco:sync":
        stage.heardLink(event.data.state, event.data.error);
        break;
      // A Comment on the canvas's ink: the composer is its slot holder's.
      case "cawco:compose":
      case "cawco:compose-at":
      case "cawco:comment-placed":
        actions?.composer?.(event.data);
        break;
      case SHORTCUT_MESSAGE: {
        // A shell combo the canvas left unhandled: the shell's, as from its own keys.
        const name = previewShortcut(event.data);
        if (name) {
          runShellShortcut(name);
        }
        break;
      }
      // A press on an element (no drag), for whoever hosts the dashboard (the Decisions tab).
      case "cawco:element-press":
        window.parent.postMessage(event.data, location.origin);
        break;
      default:
        break;
    }
  }

  // The dashboard's theme turning tells every canvas: it draws in the dashboard's scheme, never the OS's.
  $effect(() => {
    const now = theme.resolved;
    for (const stage of untrack(() => [...stages.values()])) {
      stage.tellTheme(now);
    }
  });

  /** Each slot a stage may stand over is watched for its size. */
  $effect(() => {
    for (const stage of stages.values()) {
      for (const slot of Object.values(stage.slots)) {
        if (slot) {
          slotSizes?.observe(slot);
        }
      }
    }
  });
</script>

<svelte:window onmessage={receive} />

{#each [...stages.values()] as stage (stage.id)}
  <Portal>
    <!-- The phone's panel is the sheet (--layer-sheet): the canvas stands in
         it (stage.svelte.ts sets data-over-sheet). Docked in a panel, its
         corners are the panel's where it stands in them (stage.svelte.ts
         `cornersIn`). -->
    <div
      data-standing={stage.at === "composer" || undefined}
      data-slot="canvas-stage"
      class="fades fixed z-(--layer-stage) overflow-hidden fold-flat ground-here data-over-sheet:z-(--layer-over-sheet) data-standing:border-b data-standing:border-b-ui"
      data-artifact={stage.id}
      hidden
      bind:this={stage.el}
      {@attach () => {
        stage.place();
      }}
    >
      {#if stage.src}
        <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: load starts the overlay handshake. -->
        <!-- biome-ignore lint/security/useIframeSandbox: the previewed app runs on its own origin (the preview proxy's), which is the boundary; a sandbox would take the forms, popups and downloads it is being tried with. -->
        <iframe
          allow="clipboard-write"
          class="block size-full scheme-inherit"
          onload={() => stage.hello()}
          src={stage.src}
          title="Canvas"
          bind:this={stage.frame}
        ></iframe>
        {#if stage.down}
          <!-- Nothing serves the canvas: every frame's down state, over its frame. -->
          {const FrameDown = $derived((await downStatesModule()).FrameDown)}
          <FrameDown
            class="absolute inset-0"
            down={stage.down.down}
            onretry={() => stage.reload()}
            why={stage.down.why}
          />
        {/if}
      {:else if stage.unreached}
        <!-- The hub's refusal (every preview port in use, a pass not given), in its words, and Try again asks again. -->
        <div class="p-inset">
          <Alert variant="destructive">
            <AlertTitle
              ><span class="text-pretty wrap-anywhere">{stage.unreached}</span
              ></AlertTitle
            >
            <AlertAction>
              <Button
                label={commonWords.tryAgain}
                onclick={() => stage.again()}
                size="sm"
                primary={stage.id === firstRefused ? claim : undefined}
              />
            </AlertAction>
          </Alert>
        </div>
      {/if}
      {#if stage.at === "panel" && !(stage.down || stage.unreached)}
        <!-- Docked in the panel, the canvas on its way waits as any page
             there does (PreviewPane's cover), from the press. -->
        <div class="pointer-events-none absolute inset-0">
          <SkeletonOf
            label={waitWords.preview}
            bones={pageBones}
            fill
            loading={!stage.connected}
            place="files:canvas-cover"
          />
        </div>
      {/if}
      {#if stage.at === "composer" && stage.grab && stage.grabValue}
        {#each HANDLES as handle (handle)}
          <CanvasGrip
            corner={stage.corner}
            {handle}
            ondown={(which, event) => stage.grab?.down(which, event)}
            onkey={(which, event) => stage.grab?.key(which, event)}
            text={stage.grabValue.corner.text}
            value={handle === "top"
              ? stage.grabValue.top
              : stage.grabValue.corner}
          />
        {/each}
      {/if}
    </div>
  </Portal>
{/each}
