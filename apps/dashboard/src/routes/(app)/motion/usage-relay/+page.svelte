<script lang="ts">
  /**
   * The usage popover (the relay) on a bench: the real strip and its real
   * popover (the rail's, on the desk) or sheet (on the phone), fed a staged
   * forecast with no hub, in the reader's theme (its Theme switch sets it,
   * as the dashboard's own does). `?n=` 6 | 20 the number
   * of Claude accounts, `?view=` desktop | phone where it opens; on a desk
   * the phone view is this page at
   * 390×844 in a frame. Six: five accounts in Petralab (a group) and one in
   * Omar Al Matar (ungrouped); twenty adds Northwind's four (a group) and
   * Acme's two (ungrouped) (`stage.ts`); `?stop=1` stops the relay inside the
   * five hours, `?stop=2` puts every account at its limit. The picker stops its pointerdowns so a press on
   * it never reads as a press outside the popover.
   */
  import { onMount } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import UsageMeter from "#lib/cawco/UsageMeter.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { screenFrameVariants } from "#lib/components/ui/screen-frame/index.js";
  import { theme } from "#lib/theme.svelte.js";
  import { page } from "$app/state";
  import { stageUsage, unstageUsage } from "./stage";

  const count = $derived(page.url.searchParams.get("n") === "20" ? 20 : 6);
  const view = $derived(
    page.url.searchParams.get("view") === "phone" ? "phone" : "desktop"
  );
  /** This page drawn inside the desk's phone frame. */
  const framed = $derived(page.url.searchParams.get("frame") === "1");
  const narrow = new MediaQuery(
    "(hover: none), (pointer: coarse), (max-width: 640px)"
  );

  $effect(() => {
    stageUsage(count, page.url.searchParams.get("stop"));
  });

  const hrefOf = (key: string, value: string) => {
    const query = new URLSearchParams(page.url.search);
    query.set(key, value);
    query.delete("frame");
    return `?${query}`;
  };
  const frameSrc = $derived.by(() => {
    const query = new URLSearchParams(page.url.search);
    query.set("frame", "1");
    return `?${query}`;
  });

  /** The strip on screen: the bench's own on a phone, else the rail's. */
  const ownStrip = $derived(narrow.current);
  const phoneFrame = $derived(!narrow.current && view === "phone");

  /**
   * Opens the strip's popover or sheet, once it has drawn, as a press of the
   * pointer does (a pointerdown, then the click): the strip opens a pointer's
   * press with no focus ring, as it does for a person.
   */
  function openStrip() {
    const scope = ownStrip
      ? document.querySelector("[data-bench-strip]")
      : document;
    const hit = scope?.querySelector<HTMLElement>(
      "[data-strip-hit]:not([data-state='open']):not([aria-expanded='true'])"
    );
    hit?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    hit?.click();
  }
  onMount(() => {
    let frame = 0;
    const timer = setTimeout(() => {
      frame = requestAnimationFrame(() => {
        if (!phoneFrame) {
          openStrip();
        }
      });
    }, 400);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      unstageUsage();
    };
  });

  const THEMES = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ] as const;
  const SWITCHES = [
    {
      key: "n",
      label: "Accounts",
      options: [
        { value: "6", label: "6" },
        { value: "20", label: "20" },
      ],
    },
    {
      key: "view",
      label: "View",
      options: [
        { value: "desktop", label: "Desktop popover" },
        { value: "phone", label: "Phone sheet" },
      ],
    },
  ] as const;
  const current = (key: string): string =>
    ({ n: String(count), view })[key] ?? "";
</script>

<svelte:head><title>Usage relay | CawCo</title></svelte:head>

{#if !framed}
  <nav
    aria-label="Usage popover bench"
    class="pointer-events-auto relative z-(--z) flex flex-wrap justify-end gap-x-space-4 gap-y-space-2 p-space-2"
    style:--z="calc(var(--layer-float) + 20)"
    onpointerdown={(event) => event.stopPropagation()}
  >
    <span class="flex items-center gap-space-1">
      <span class="type-meta text-tx-2">Theme</span>
      {#each THEMES as option (option.value)}
        <Button
          aria-pressed={theme.resolved === option.value}
          onclick={() => theme.set(option.value)}
          size="xs"
          variant={theme.resolved === option.value ? "default" : "outline"}
          >{option.label}</Button
        >
      {/each}
    </span>
    {#each SWITCHES as each (each.key)}
      <span class="flex items-center gap-space-1">
        <span class="type-meta text-tx-2">{each.label}</span>
        {#each each.options as option (option.value)}
          <Button
            aria-current={current(each.key) === option.value
              ? "page"
              : undefined}
            href={hrefOf(each.key, option.value)}
            size="xs"
            variant={current(each.key) === option.value ? "default" : "outline"}
            >{option.label}</Button
          >
        {/each}
      </span>
    {/each}
    <Button onclick={openStrip} size="xs" variant="outline">Open</Button>
  </nav>
{/if}

{#if phoneFrame}
  <div class="grid place-items-center p-space-4">
    <!-- biome-ignore lint/security/useIframeSandbox: a /motion bench framing the dashboard's own route; it needs scripts and its origin, and with both a sandbox holds nothing back. -->
    <iframe
      class={screenFrameVariants()}
      height="844"
      src={frameSrc}
      title="Phone sheet"
      width="390"
    ></iframe>
  </div>
{:else if ownStrip}
  <div class="px-space-3" data-bench-strip>
    <UsageMeter variant="home" />
  </div>
{/if}
