<script lang="ts">
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import Colour from "./Colour.svelte";
  import Elevation from "./Elevation.svelte";
  /**
   * One foundation group (foundations.ts) drawn in the scheme of the pane
   * it stands in: every token renders through `var()` or its `type-*` utility
   * and reports what the browser computes for it there. No values are duplicated.
   */
  import type { Foundation, Kind } from "./foundations.js";
  import Layout from "./Layout.svelte";
  import Motion from "./Motion.svelte";
  import Spacing from "./Spacing.svelte";
  import TypeSpecimen from "./TypeSpecimen.svelte";

  let { foundation }: { foundation: Foundation } = $props();

  /** What the page computed for each specimen, read once after layout. */
  let readings = $state.raw(new Map<string, string>());

  /** The CSS property each token kind probes and reads back. */
  const PROPERTY: Record<Kind, string> = {
    colour: "background-color",
    face: "font-family",
    size: "font-size",
    leading: "line-height",
    tracking: "letter-spacing",
    weight: "font-weight",
    type: "font-size",
    space: "width",
    measure: "width",
    radius: "border-top-left-radius",
    shadow: "box-shadow",
    duration: "transition-duration",
    ease: "transition-timing-function",
    breakpoint: "width",
    layer: "z-index",
  };

  /** Static utility classes for each type role so Tailwind emits them. */
  const TYPE_CLASS: Record<string, string> = {
    "type-meta": "type-meta",
    "type-code": "type-code liga-none",
    "type-body": "type-body",
    "type-label": "type-label",
    "type-title": "type-title",
    "type-kpi": "type-kpi",
  };

  /** Sets the token on its probe element so the single pass reads it back. */
  const probe = (kind: Kind, name: string) => (node: HTMLElement) => {
    if (kind !== "type") {
      node.style.setProperty(PROPERTY[kind], `var(${name})`);
    }
    node.dataset.token = name;
    node.dataset.kind = kind;
    node.dataset.property = PROPERTY[kind];
  };

  /**
   * Reads every probe's computed value at once as the group mounts, once
   * its probes' own attachments have named them (the microtask after the
   * mount's effects), so the values stand in its first paint: one style
   * pass, no layout read. Read a frame later, each value came after the
   * group was drawn, and the Typography group grew 672 to 800px as its lines
   * took them (a role's line wrapping beside its wider value), moving every
   * section below it.
   */
  const readAll = (node: HTMLElement) => {
    let gone = false;
    queueMicrotask(() => {
      if (!gone) {
        readings = readProbes(node);
      }
    });
    return () => {
      gone = true;
    };
  };

  /** Each probe's computed value under `node`, by its token. */
  const readProbes = (node: HTMLElement): Map<string, string> => {
    const read = new Map<string, string>();
    for (const one of node.querySelectorAll<HTMLElement>("[data-token]")) {
      const { token, kind, property } = one.dataset;
      if (!(token && property)) {
        continue;
      }
      const style = getComputedStyle(one);
      if (kind === "type") {
        read.set(
          token,
          `${style.fontSize} on ${style.lineHeight}, weight ${style.fontWeight}, ${firstFace(style.fontFamily)}`
        );
      } else {
        read.set(token, style.getPropertyValue(property));
      }
    }
    return read;
  };

  /** Multi-shelf wide groups flow across two columns when roomy. */
  const flowing = $derived(foundation.shelves.length >= 4 && foundation.wide);

  /** A token's name past its kind prefix: `--color-bg-2` -> "bg-2". */
  const short = (name: string) => name.replace(KIND_PREFIX, "");

  /** A token name's kind prefix stripped for display. */
  const KIND_PREFIX =
    /^--(?:color|font-weight|font|text|leading|tracking|spacing|radius|shadow|duration|ease|breakpoint|container|layer)-/u;

  /** The first family a face names. */
  const firstFace = (value: string | undefined) =>
    value?.split(",")[0]?.replaceAll('"', "").trim() ?? "";

  /**
   * Each type role: a line of what it sets in the product, and what it is
   * for. A `whole` line never wraps, as the product sets it: a command
   * broken at its hyphens (`-` over `-all`) reads as another command.
   */
  const ROLE: Record<string, { sample: string; use: string; whole?: true }> = {
    "type-kpi": { sample: "14,280", use: "A figure read at a glance" },
    "type-title": {
      sample: "Deploy the hub to build-box",
      use: "The head of a screen, sheet or card",
    },
    "type-label": {
      sample: "Machine",
      use: "A control, a field's name, a row's name",
    },
    "type-body": {
      sample: "The session finished its checks and waits for your review.",
      use: "Reading text",
    },
    "type-meta": {
      sample: "Changed 3 files on studio-mac 2 min ago",
      use: "Times, counts and facts beside a name",
    },
    "type-code": {
      sample: "bun run check --all",
      use: "Commands, paths and output",
      whole: true,
    },
  };
</script>

{#if foundation.inUse === "colour"}
  <Colour />
{:else if foundation.inUse === "spacing"}
  <Spacing />
{:else if foundation.inUse === "elevation"}
  <Elevation />
{:else if foundation.inUse === "layout"}
  <Layout />
{:else if foundation.inUse === "motion"}
  <Motion />
{:else}
  <div
    class={flowing ? "columns-2 gap-groups" : "flex flex-col gap-groups"}
    {@attach readAll}
  >
    {#each foundation.shelves.filter((one) => one.names.length > 0) as shelf (shelf.title)}
      <div
        class={[
          "flex flex-col gap-items",
          flowing && "mb-groups break-inside-avoid",
        ]}
      >
        {#if foundation.shelves.length > 1}
          <h4 class="text-tx-2 type-meta">{shelf.title}</h4>
        {/if}
        {#if shelf.kind === "colour"}
          <ul class="flex flex-col gap-inside">
            {#each shelf.names as name (name)}
              <li class="flex min-w-0 items-center gap-items">
                <span
                  class={[
                    "size-5 flex-none rounded-xs",
                    edgeVariants({ rise: "flat" }),
                  ]}
                  {@attach probe(shelf.kind, name)}
                ></span>
                <span class="truncate type-meta">{short(name)}</span>
              </li>
            {/each}
          </ul>
        {:else if shelf.kind === "type"}
          <ul class="flex flex-col gap-groups">
            {#each shelf.names as name (name)}
              <li class="flex items-baseline justify-between gap-groups">
                <span
                  class={[
                    "min-w-0 text-tx",
                    TYPE_CLASS[name],
                    ROLE[name]?.whole && "whitespace-nowrap",
                  ]}
                  {@attach probe(shelf.kind, name)}
                >
                  {ROLE[name]?.sample}
                </span>
                <span class="flex flex-col items-end text-end">
                  <span class="type-label">{name.replace("type-", "")}</span>
                  <span class="text-tx-2 type-meta">{ROLE[name]?.use}</span>
                  <span class="text-tx-2 tabular-nums type-meta"
                    >{readings.get(name)}</span
                  >
                </span>
              </li>
            {/each}
          </ul>
        {:else if shelf.kind === "face" || shelf.kind === "size" || shelf.kind === "leading" || shelf.kind === "tracking" || shelf.kind === "weight"}
          <ul class="flex flex-col gap-items">
            {#each shelf.names as name (name)}
              <li class="flex min-w-0 flex-col gap-inside">
                <span
                  class={[
                    "min-w-0 text-tx",
                    shelf.kind === "leading" && "max-w-48 type-body",
                  ]}
                  {@attach probe(shelf.kind, name)}
                >
                  {shelf.kind === "leading"
                    ? "The session on build-box finished its checks and waits for your review."
                    : "Move the session to studio-mac"}
                </span>
                <span class="text-tx-2 type-meta">
                  {short(name)}: {shelf.kind === "face"
                    ? firstFace(readings.get(name))
                    : readings.get(name)}
                </span>
              </li>
            {/each}
          </ul>
        {:else if shelf.kind === "space" || shelf.kind === "breakpoint"}
          <ul class="flex flex-col gap-items">
            {#each shelf.names as name (name)}
              <li class="flex items-center gap-items">
                <span class="w-32 flex-none truncate type-meta">
                  {name === "--spacing" ? "unit" : short(name)}
                  <span class="text-tx-2 tabular-nums"
                    >{readings.get(name)}</span
                  >
                </span>
                <span class="min-w-0 flex-1 overflow-clip fold-flat">
                  <span
                    class={[
                      "block h-2 rounded-xs bg-accent",
                      shelf.kind === "space" && "max-w-full",
                      shelf.kind === "breakpoint" && "origin-left scale-x-25",
                    ]}
                    {@attach probe(shelf.kind, name)}
                  ></span>
                </span>
              </li>
            {/each}
          </ul>
        {:else if shelf.kind === "measure"}
          <ul class="flex flex-col gap-items">
            {#each shelf.names as name (name)}
              <li class="flex items-center gap-items">
                <span class="w-32 flex-none truncate type-meta">
                  {short(name)}
                  <span class="text-tx-2 tabular-nums"
                    >{readings.get(name)}</span
                  >
                </span>
                <span class="min-w-0 flex-1 overflow-clip fold-flat">
                  <span
                    class="block h-2 origin-left scale-x-25 rounded-xs bg-accent"
                    {@attach probe(shelf.kind, name)}
                  ></span>
                </span>
              </li>
            {/each}
          </ul>
        {:else if shelf.kind === "layer"}
          <ul class="flex flex-col gap-items">
            {#each shelf.names as name (name)}
              {const z = $derived(
                Number.parseInt(readings.get(name) ?? "0", 10) || 0
              )}
              <li class="flex items-center gap-items">
                <span
                  class="w-32 flex-none truncate type-meta"
                  {@attach probe(shelf.kind, name)}
                >
                  {short(name)}
                  <span class="text-tx-2 tabular-nums">{z}</span>
                </span>
                <span class="min-w-0 flex-1 overflow-clip fold-flat">
                  <span
                    class="block h-2 w-(--bar) max-w-full rounded-xs bg-tx-2"
                    style:--bar={`${Math.min(100, (z / 160) * 100)}%`}
                  ></span>
                </span>
              </li>
            {/each}
          </ul>
        {:else if shelf.kind === "radius" || shelf.kind === "shadow"}
          <ul class="flex flex-wrap gap-groups">
            {#each shelf.names as name (name)}
              <li class="flex w-24 flex-col gap-items">
                <span
                  class={[
                    "block size-16 ground-here",
                    shelf.kind === "radius" && edgeVariants({ rise: "flat" }),
                    shelf.kind === "shadow" && "rounded-sm",
                  ]}
                  {@attach probe(shelf.kind, name)}
                ></span>
                <span class="truncate type-meta">{short(name)}</span>
                {#if shelf.kind === "radius"}
                  <span class="text-tx-2 type-meta">{readings.get(name)}</span>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/each}
    {#if foundation.glyphs}
      <TypeSpecimen />
    {/if}
  </div>
{/if}
