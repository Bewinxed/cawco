<script lang="ts">
  /**
   * Motion in use: six real kit pieces, one for each pairing of a shared
   * duration and curve, each moving on its own when pressed, clicked or
   * dragged, never on a loop of its own (the loop's pieces are the loop).
   * Each names its tokens and shows what the page computes for the
   * duration. Play all turns every piece at once.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import {
    above,
    Elevated,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import { IconChevronRight, IconSend } from "#lib/icons.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";

  /** Each piece: its duration and curve tokens, and what that pairing moves. */
  const SPECIMENS = [
    {
      id: "fold",
      duration: "fast",
      curve: "out",
      use: "A fold's chevron, a press",
    },
    {
      id: "toggles",
      duration: "base",
      curve: "in-out",
      use: "A switch, a tick",
    },
    {
      id: "drawer",
      duration: "slow",
      curve: "drawer",
      use: "A card opening from its trigger",
    },
    {
      id: "lens",
      duration: "slow",
      curve: "spring",
      use: "A pick gliding to its place",
    },
    {
      id: "send",
      duration: "base",
      curve: "elastic",
      use: "A glyph arriving in its slot",
    },
    {
      id: "loop",
      duration: "loop",
      curve: null,
      use: "A spinner, a live dot",
    },
  ] as const;

  /**
   * What the page computes for each duration, in ms, read off the root's
   * tokens as the group mounts, so its first paint says them: read a frame
   * later, each stood at 0ms on the first paint and changed width after it.
   */
  let ms = $state.raw(new Map<string, number>());
  const read = () => {
    ms = new Map([
      ["fast", dur("--duration-fast")],
      ["base", dur("--duration-base")],
      ["slow", dur("--duration-slow")],
      ["loop", dur("--duration-loop")],
    ]);
  };

  let foldOpen = $state(false);
  let on = $state(false);
  let opened = $state(false);
  const SEGMENTS = ["Day", "Week", "Month"];
  let range = $state("Day");
  let sending = $state(false);
  let sendTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(sendTimer));

  /** Send runs for one loop, then its check and "Sent" arrive in the slot. */
  const send = () => {
    if (sending) {
      return;
    }
    sending = true;
    sendTimer = setTimeout(() => {
      sending = false;
    }, dur("--duration-loop"));
  };

  /** Every piece turned at once. */
  const playAll = () => {
    foldOpen = !foldOpen;
    on = !on;
    opened = !opened;
    range = SEGMENTS[(SEGMENTS.indexOf(range) + 1) % SEGMENTS.length] ?? "Day";
    send();
  };

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

<div class="flex flex-col gap-space-3" {@attach read}>
  <div class="flex justify-end">
    <Button label="Play all" onclick={playAll} size="sm" variant="neutral" />
  </div>
  <ul class="grid gap-space-3 @phone:grid-cols-2">
    {#each SPECIMENS as specimen (specimen.id)}
      <li
        data-level={panelLevel}
        class={elevatedVariants({
          look: "panel",
          class: "flex min-w-0 flex-col gap-space-3",
        })}
      >
        <div class="flex flex-col">
          <p class="type-label">
            {specimen.duration}
            <span class="text-tx-2 tabular-nums"
              >{ms.get(specimen.duration) ?? 0}ms</span
            >{#if specimen.curve}<span class="ms-space-3">{specimen.curve}</span
              >{/if}
          </p>
          <p class="text-tx-2 type-code">
            --duration-{specimen.duration}{#if specimen.curve}<span
                class="ms-space-3">--ease-{specimen.curve}</span
              >{/if}
          </p>
          <p class="text-tx-2 type-meta">{specimen.use}</p>
        </div>
        <div class="flex min-h-control-lg flex-wrap items-center gap-space-3">
          {#if specimen.id === "fold"}
            <!-- The fold on a line of its own, what stands after it below:
                 opening, it moves down with the fold frame by frame. -->
            <Collapsible.Root bind:open={foldOpen} class="basis-full">
              <Collapsible.Trigger class="group" look="fold">
                <IconChevronRight
                  aria-hidden="true"
                  class="size-icon-sm flex-none transition-[transform] duration-(--duration-fast) ease-out group-state-open:transform-(--chev-turn)"
                  style="--chev-turn: rotate(90deg)"
                />
                <span>3 checks</span>
              </Collapsible.Trigger>
              <Collapsible.Content>
                <p class="pt-space-1 pl-space-4 text-tx-2 type-meta">
                  Types, lint and contrast passed
                </p>
              </Collapsible.Content>
            </Collapsible.Root>
            <Button label="Press" size="sm" variant="neutral" />
          {:else if specimen.id === "toggles"}
            <Switch aria-label="Notify" bind:checked={on} />
            <Checkbox aria-label="Done" bind:checked={on} />
          {:else if specimen.id === "drawer"}
            <div class="relative flex flex-col items-start gap-space-2">
              <Button
                aria-expanded={opened}
                label={opened ? "Close" : "Open"}
                onclick={() => {
                  opened = !opened;
                }}
                size="sm"
                variant="neutral"
              />
              <div
                class="transition-[opacity,translate,scale] duration-(--duration-slow) ease-drawer data-[open=false]:pointer-events-none data-[open=false]:-translate-y-1 data-[open=false]:scale-95 data-[open=false]:opacity-0 motion-reduce:transition-[opacity] motion-reduce:data-[open=false]:translate-y-0 motion-reduce:data-[open=false]:scale-100"
                aria-hidden={!opened}
                data-open={opened}
                inert={!opened}
              >
                <Elevated
                  ><p class="type-label">studio-mac, 2 sessions</p></Elevated
                >
              </div>
            </div>
          {:else if specimen.id === "lens"}
            <ToggleGroup.Root
              aria-label="Range"
              type="single"
              bind:value={range}
            >
              {#each SEGMENTS as segment (segment)}
                <ToggleGroup.Item value={segment}>{segment}</ToggleGroup.Item>
              {/each}
            </ToggleGroup.Root>
          {:else if specimen.id === "send"}
            <Button
              variant="primary"
              doneLabel="Sent"
              icon={IconSend}
              label="Send"
              onclick={send}
              pending={sending}
              pendingGlyph="sending"
              pendingLabel="Sending"
              size="sm"
              words={["Send", "Sending", "Sent"]}
            />
          {:else}
            <Spinner />
            <LiveDot size="row" />
          {/if}
        </div>
      </li>
    {/each}
  </ul>
</div>
