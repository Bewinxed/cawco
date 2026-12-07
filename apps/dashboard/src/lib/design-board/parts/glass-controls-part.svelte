<script lang="ts">
  /**
   * Every Liquid Glass and capsule control CawCo draws at the glass's 36px
   * height (`--spacing-control-md`), on one page, light over dark, as each
   * stands today: the capsule Button alone; a side panel's head (the real
   * SideSurface, its glass, the prominent capsule and Close); the glass
   * floating beside a block in the transcript (InlineBlock's acts, shown at
   * rest) and a replaced block's jump; a dialog's Close (the real Dialog)
   * and the delegate shelf's; the phone's bar glass; and the 32px compact
   * control and the kit's 38px tab track beside a 36px glass and the 52px
   * band a head stands it in, so the heights read against each other. Nothing here is restyled: it is
   * the audit the redesign starts from. Its dials set the control's height
   * (`--spacing-control-md`), a capsule's side padding (`--capsule-px`) and
   * its least width (`--capsule-min-w`) on this page alone, so each control
   * here that reads them follows.
   */
  import { commonWords } from "@cawco/core/words/common";
  import ModeSwitch from "#lib/cawco/preview/ModeSwitch.svelte";
  import type { HeadItem } from "#lib/cawco/side/head.js";
  import { HEAD_PRIORITY } from "#lib/cawco/side/head.js";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import BarGlassFrame from "#lib/components/ui/bar-glass/bar-glass-frame.svelte";
  import {
    BarGlass,
    BarItem,
    BarMore,
  } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Dialog from "#lib/components/ui/dialog/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { Elevated, standOnPane } from "#lib/components/ui/elevated/index.js";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import {
    IconArtifactPage,
    IconChat,
    IconCheck,
    IconClose,
    IconExternal,
    IconPlus,
    IconRefresh,
    IconSend,
    IconUndock,
  } from "#lib/icons.js";
  import SchemePair from "./SchemePair.svelte";

  let {
    height,
    padding,
    minWidth,
  }: {
    /** The control's height in px, set as `--spacing-control-md`: the capsule, the glass and every height worked from it follow. */
    height: number;
    /** A capsule of words' side padding in px, set as `--capsule-px` over the mark box's even room. */
    padding: number;
    /** A capsule of words' least width in px, set as `--capsule-min-w`. */
    minWidth: number;
  } = $props();

  // What the part stands on is the session pane, as the transcript's is.
  standOnPane();

  let mode = $state<"interact" | "comment" | "draw">("comment");
  let span = $state("Week");

  /** A page's head: the mode in its centre, Comments counted and Reload in its glass, Undock in More, Send 3 the prominent capsule. */
  const pageItems: HeadItem[] = $derived([
    {
      key: "mode",
      priority: HEAD_PRIORITY.mode,
      bar: modeBar,
      menu: modeMenu,
      group: true,
      place: "centre",
    },
    {
      key: "send",
      priority: HEAD_PRIORITY.send,
      bar: sendBar,
      menu: sendMenu,
      place: "prominent",
      words: true,
    },
    {
      key: "comments",
      priority: HEAD_PRIORITY.comments,
      bar: commentsBar,
      menu: commentsMenu,
      count: { glyph: IconChat, n: 2, of: "Comments" },
    },
    {
      key: "reload",
      priority: HEAD_PRIORITY.reload,
      bar: reloadBar,
      menu: reloadMenu,
    },
    {
      key: "undock",
      priority: HEAD_PRIORITY.undock,
      bar: undockMenu,
      menu: undockMenu,
      place: "more",
    },
  ]);

  /** A design's head: Comments in its glass, Pick this the prominent capsule. */
  const designItems: HeadItem[] = $derived([
    {
      key: "pick",
      priority: HEAD_PRIORITY.pick,
      bar: pickBar,
      menu: pickMenu,
      place: "prominent",
      words: true,
    },
    {
      key: "comments",
      priority: HEAD_PRIORITY.comments,
      bar: commentsBar,
      menu: commentsMenu,
    },
  ]);
</script>

{#snippet modeBar()}
  <ModeSwitch
    {mode}
    onchange={(next) => {
      mode = next;
    }}
  />
{/snippet}
{#snippet modeMenu()}
  <DropdownMenu.Item>Comment</DropdownMenu.Item>
{/snippet}
{#snippet sendBar()}
  <Button shape="capsule" variant="primary">
    <IconSend aria-hidden="true" />
    <span class="in-form-compact:hidden">Send</span><span class="num">3</span>
  </Button>
{/snippet}
{#snippet sendMenu()}
  <DropdownMenu.Item><IconSend /><span>Send 3</span></DropdownMenu.Item>
{/snippet}
{#snippet pickBar()}
  <Button label="Pick this" shape="capsule" variant="primary" />
{/snippet}
{#snippet pickMenu()}
  <DropdownMenu.Item><IconCheck /><span>Pick this</span></DropdownMenu.Item>
{/snippet}
{#snippet commentsBar()}
  <BarItem count={2} icon={IconChat} label="Comments" />
{/snippet}
{#snippet commentsMenu()}
  <DropdownMenu.Item><IconChat /><span>Comments</span></DropdownMenu.Item>
{/snippet}
{#snippet reloadBar()}
  <BarItem icon={IconRefresh} label="Reload" />
{/snippet}
{#snippet reloadMenu()}
  <DropdownMenu.Item><IconRefresh /><span>Reload</span></DropdownMenu.Item>
{/snippet}
{#snippet undockMenu()}
  <DropdownMenu.Item><IconUndock /><span>Undock</span></DropdownMenu.Item>
{/snippet}

{#snippet group(name: string)}
  <h3 class="m-0 type-label text-tx-2 max-phone:ps-space-4">{name}</h3>
{/snippet}

<!-- The dials' values, set on this page alone: the tokens themselves, so
     every control here reads them as the product would. A token worked from
     another is computed where it is declared (theme.css `:root`), so each
     worked from the height is worked again here by theme.css's own sums:
     the glass's items stand its pad inside it, and the band, rooms, corners
     and offsets read the dialled height. -->
<!-- prettier-ignore -->
<div
  class="contents"
  style:--spacing-row-compact="calc(var(--spacing-control-md) - 2 * var(--spacing-glass-pad))"
  style:--spacing-row-text="calc(var(--spacing-row-compact) + var(--spacing-space-3))"
  style:--spacing-bar-float="calc(var(--spacing-bar-inset) + var(--spacing-control-md))"
  style:--spacing-bar-band="calc(var(--spacing-control-md) + 2 * var(--spacing-bar-inset))"
  style:--spacing-top-bar-glass="calc((var(--spacing-top-bar) - var(--spacing-control-md)) / 2)"
  style:--spacing-block-acts="calc(var(--spacing-control-md) + var(--spacing-space-2))"
  style:--radius-pane="calc(var(--spacing-control-md) / 2 + var(--spacing-bar-inset))"
  style:--glass-round="calc(var(--spacing-control-md) / 2)"
  style:--top-bar-tabs="calc(var(--spacing-top-bar) - var(--spacing-control-md) / 2)"
  style:--lead-glyph-pad="calc(var(--spacing-space-3) - (var(--spacing-row-compact) - var(--spacing-icon-md)) / 2)"
  style:--capsule-min-w="{minWidth}px"
  style:--capsule-px="{padding}px"
  style:--spacing-control-md="{height}px"
>
  <SchemePair stacked>
    {#snippet children()}
      <div class="flex flex-col gap-space-8 pbe-space-4">
        <!-- a) The capsule Button on its own, every form a caller draws. -->
        <section class="flex flex-col gap-space-3" data-group="capsules">
          {@render group("Capsule buttons")}
          <div class="flex flex-wrap items-center gap-space-3">
            <Button
              aria-label="Add"
              icon={IconPlus}
              shape="capsule"
              size="icon"
            />
            <Button label="Deploy" shape="capsule" />
            <Button icon={IconSend} label="Send" shape="capsule" />
            <Button label="Pick this" shape="capsule" variant="primary" />
            <Button icon={IconCheck} label="Picked" shape="capsule" />
          </div>
        </section>

        <!-- b) A side panel's head as SideSurface draws it beside a
           conversation, its glass, the prominent capsule and Close on the
           bar band. -->
        <section class="flex flex-col gap-space-3" data-group="panel-head">
          {@render group("Panel header bar")}
          <div class="grid grid-cols-fit-80 gap-space-4 bg-bg-2 p-space-4">
            <div class="flex h-56 min-w-0 flex-col">
              <SideSurface
                items={pageItems}
                label="Preview"
                of="preview"
                onclose={() => undefined}
                placement="beside"
                title="Release health"
              >
                <div
                  class="flex size-full flex-col gap-space-2 bg-bg p-space-6 pt-(--side-room)"
                >
                  <p class="m-0 type-title text-tx">This week</p>
                  <p class="m-0 type-body text-tx-2">
                    12 merged, 3 waiting on review, no failed checks.
                  </p>
                </div>
              </SideSurface>
            </div>
            <div class="flex h-56 min-w-0 flex-col">
              <SideSurface
                items={designItems}
                label="Preview"
                of="preview"
                onclose={() => undefined}
                placement="beside"
                title="Onboarding · sign-in"
              >
                <div
                  class="flex size-full flex-col gap-space-2 bg-bg p-space-6 pt-(--side-room)"
                >
                  <p class="m-0 type-title text-tx">Welcome back</p>
                  <p class="m-0 type-body text-tx-2">
                    Sign in with your passkey to reach your machines.
                  </p>
                </div>
              </SideSurface>
            </div>
          </div>
        </section>

        <!-- c) The glass beside a block in a reply (InlineBlock's acts, here
           at rest rather than under the pointer), and a replaced block's
           jump floating on its frame. -->
        <section class="flex flex-col gap-space-3" data-group="inline-acts">
          {@render group("Inline preview actions")}
          <div
            class="flex flex-wrap items-start gap-space-6 max-phone:ps-space-4"
          >
            <figure
              class="relative m-0 block-acts-room w-fit max-w-full min-w-0"
            >
              <div class="w-96 max-w-full">
                <Elevated look="panel">
                  <p class="m-0 type-title text-tx">Spend by day</p>
                  <p class="mt-space-2 mb-0 type-body text-tx-2">
                    $41.20 today across 6 sessions, $3.10 above Tuesday.
                  </p>
                </Elevated>
              </div>
              <div class="absolute end-0 top-0 flex flex-col gap-space-2">
                <BarGlass form="group">
                  <BarItem icon={IconArtifactPage} label="Keep as artifact" />
                </BarGlass>
                <BarGlass form="group">
                  <BarItem icon={IconExternal} label="Open in panel" />
                </BarGlass>
              </div>
            </figure>
            <div class="w-96 max-w-full">
              <Elevated look="panel">
                <div class="max-h-40 min-w-0 overflow-hidden opacity-50" inert>
                  <p class="m-0 type-title text-tx">Spend by day</p>
                  <p class="mt-space-2 mb-space-8 type-body text-tx-2">
                    $38.90 today across 5 sessions.
                  </p>
                </div>
                <div class="absolute start-space-3 bottom-space-3">
                  <BarGlass form="group">
                    <BarItem form="words" label="Jump to latest" tip={false}>
                      Jump to latest
                    </BarItem>
                  </BarGlass>
                </div>
              </Elevated>
            </div>
          </div>
        </section>

        <!-- d) Close on a layer: the real Dialog's (LayerClose on its title's
           line), and the delegate shelf's header. -->
        <section class="flex flex-col gap-space-3" data-group="close">
          {@render group("Dialog and sheet close")}
          <div
            class="flex flex-wrap items-start gap-space-6 max-phone:ps-space-4"
          >
            <div class="relative h-60 w-128 max-w-full contain-layout">
              <Dialog.Root open>
                <Dialog.Content
                  escapeKeydownBehavior="ignore"
                  interactOutsideBehavior="ignore"
                  modal={false}
                  onOpenAutoFocus={(event) => event.preventDefault()}
                  portalProps={{ disabled: true }}
                  preventScroll={false}
                  trapFocus={false}
                >
                  <Dialog.Header>
                    <Dialog.Title>Turn off build-box?</Dialog.Title>
                  </Dialog.Header>
                  <p class="m-0 text-tx-2 type-body">
                    Its 3 running sessions stop, and it stays off until you
                    start it again.
                  </p>
                  <Dialog.Footer>
                    <Button variant="neutral">Not now</Button>
                    <Button variant="primary">Turn off</Button>
                  </Dialog.Footer>
                </Dialog.Content>
              </Dialog.Root>
            </div>
            <div class="w-80 max-w-full">
              <Elevated look="float">
                <header
                  class="flex h-control-lg items-center gap-space-2 ps-space-2"
                >
                  <h2 class="m-0 min-w-0 flex-auto type-label text-tx">
                    4 more delegates
                  </h2>
                  <BarGlass form="group">
                    <BarItem icon={IconClose} label={commonWords.close} />
                  </BarGlass>
                </header>
                <p class="m-0 px-space-2 pbe-space-2 type-body text-tx-2">
                  Fix tray chip overflow, Move the sidebar, and 2 more.
                </p>
              </Elevated>
            </div>
          </div>
        </section>

        <!-- e) The phone's bar glass, and the heights side by side: the 32px
           compact control, the kit's 38px tab track, the 36px glass and
           capsule, the 52px band a head stands its glass in. -->
        <section class="flex flex-col gap-space-3" data-group="scale">
          {@render group("Phone bar glass and scale")}
          <div class="flex flex-wrap items-start gap-space-6">
            <div class="w-97.5 max-w-full overflow-clip">
              <BarGlassFrame width={390} />
            </div>
            <div
              class="flex flex-wrap items-center gap-space-4 max-phone:ps-space-4"
              data-slot="heights"
            >
              <figure class="m-0 flex flex-col items-start gap-space-2">
                <Button label="Filter" size="sm" />
                <figcaption class="type-meta text-tx-2">32 compact</figcaption>
              </figure>
              <figure class="m-0 flex flex-col items-start gap-space-2">
                <Tabs.Root bind:value={span}>
                  <Tabs.List aria-label="Spend by">
                    <Tabs.Trigger value="Day">Day</Tabs.Trigger>
                    <Tabs.Trigger value="Week">Week</Tabs.Trigger>
                  </Tabs.List>
                </Tabs.Root>
                <figcaption class="type-meta text-tx-2">38 tabs</figcaption>
              </figure>
              <figure class="m-0 flex flex-col items-start gap-space-2">
                <div class="flex items-center gap-space-2">
                  <BarGlass form="group">
                    <BarItem icon={IconChat} label="Comments" />
                    <BarItem icon={IconRefresh} label="Reload" />
                  </BarGlass>
                  <Button label="Send" shape="capsule" variant="primary" />
                </div>
                <figcaption class="type-meta text-tx-2">36 glass</figcaption>
              </figure>
              <figure class="m-0 flex flex-col items-start gap-space-2">
                <div
                  class="flex h-bar-band items-center rounded-sm bg-bg-2 px-bar-inset"
                >
                  <BarMore label="More">
                    <DropdownMenu.Item>Undock</DropdownMenu.Item>
                  </BarMore>
                </div>
                <figcaption class="type-meta text-tx-2">52 band</figcaption>
              </figure>
            </div>
          </div>
        </section>
      </div>
    {/snippet}
  </SchemePair>
</div>
