<script lang="ts">
  /**
   * Motion in use: each shared token moves a real chip across a track when
   * asked, never on a loop. Durations run side by side on --ease-out, so
   * fast, base and slow read against each other; curves each run over
   * --duration-slow beside their graph, so one curve reads against another.
   * Play moves every chip of its group to the other end; a row's own button
   * moves that one. With less motion, a chip lands at once.
   *
   * The names come off the theme (foundations.ts reads them through
   * Tailwind), and each value shown is what the page computes for it.
   */
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import type { Foundation } from "./foundations.js";

  let { foundation }: { foundation: Foundation } = $props();

  const durations = $derived(
    foundation.shelves.find((one) => one.kind === "duration")?.names ?? []
  );
  const curves = $derived(
    foundation.shelves.find((one) => one.kind === "ease")?.names ?? []
  );

  /** The durations a move runs on; the loop is a cycle's, read apart. */
  const MOVES = $derived(
    durations.filter((name) => name !== "--duration-loop")
  );

  /** What each shared token is for, as the theme's comments say it. */
  const ROLE: Record<string, string> = {
    "--duration-fast": "A hover, a press, a colour",
    "--duration-base": "A layer opening, a fade",
    "--duration-slow": "A move across the screen, an arrival",
    "--duration-loop": "One turn of a spinner, a pulse, a breath",
    "--ease-out": "Entrances and exits",
    "--ease-in-out": "Movement on screen",
    "--ease-drawer": "Popovers, drawers, pages",
    "--ease-spring": "A settle with no bounce",
    "--ease-elastic": "An arrival, about 5% past its mark",
  };

  /** What the page computes for each token, read once it is laid out. */
  let values = $state.raw(new Map<string, string>());
  const read = (node: HTMLElement) => {
    const frame = requestAnimationFrame(() => {
      const style = getComputedStyle(node);
      values = new Map(
        [...durations, ...curves].map((name) => [
          name,
          style.getPropertyValue(name).trim(),
        ])
      );
    });
    return () => cancelAnimationFrame(frame);
  };

  /** Which chips stand at the far end of their track. */
  let across = $state(new Set<string>());
  const move = (name: string) => {
    const next = new Set(across);
    if (next.has(name)) {
      next.delete(name);
    } else {
      next.add(name);
    }
    across = next;
  };
  /** Every chip of a group to the end the group's first chip is not at. */
  const playAll = (names: string[]) => {
    const there = !across.has(names[0] ?? "");
    const next = new Set(across);
    for (const name of names) {
      if (there) {
        next.add(name);
      } else {
        next.delete(name);
      }
    }
    across = next;
  };

  const PREFIX = /^--(?:duration|ease)-/u;
  const short = (name: string) => name.replace(PREFIX, "");

  /** Seconds or milliseconds as a whole number of milliseconds. */
  const millis = (value: string | undefined): number => {
    const number = Number.parseFloat(value ?? "");
    if (Number.isNaN(number)) {
      return 0;
    }
    return Math.round(value?.endsWith("ms") ? number : number * 1000);
  };

  const BEZIER = /cubic-bezier\(([^)]+)\)/u;
  const LINEAR = /linear\(([^)]+)\)/u;
  const PERCENT = /%$/u;
  const SPACES = /\s+/u;
  /**
   * A curve's graph as an SVG path in a 100 by 100 box, y up: a
   * cubic-bezier's, or a linear()'s stops (the spring's, the elastic's),
   * each at its given place or spread evenly as CSS spreads them.
   */
  function graph(value: string | undefined): string | null {
    const bezier = value?.match(BEZIER);
    if (bezier) {
      const [x1, y1, x2, y2] = bezier[1].split(",").map(Number);
      return `M0 100 C${x1 * 100} ${100 - y1 * 100} ${x2 * 100} ${100 - y2 * 100} 100 0`;
    }
    const stops = value?.match(LINEAR)?.[1].split(",");
    if (!stops || stops.length < 2) {
      return null;
    }
    return stops
      .map((stop, at) => {
        const [output, place] = stop.trim().split(SPACES);
        const x = place
          ? Number(place.replace(PERCENT, ""))
          : (at / (stops.length - 1)) * 100;
        return `${at === 0 ? "M" : "L"}${x.toFixed(2)} ${(100 - Number(output) * 100).toFixed(2)}`;
      })
      .join(" ");
  }
</script>

{#snippet track(name: string, duration: string, curve: string, chip: string)}
  <span class="block min-w-0 flex-1 rounded-sm bg-bg-2 p-space-1">
    <span class="@container block">
      <span
        class="block w-fit translate-x-0 transition-[translate] duration-(--move-d) ease-(--move-ease) motion-reduce:transition-none data-across:translate-x-(--travel) rtl:data-across:-translate-x-(--travel)"
        data-across={across.has(name) || undefined}
        style:--move-d={`var(${duration})`}
        style:--travel="calc(100cqw - 100%)"
        style:--move-ease={`var(${curve})`}
      >
        <Badge variant="live">{chip}</Badge>
      </span>
    </span>
  </span>
{/snippet}

<div class="flex flex-col gap-space-6" {@attach read}>
  <section class="flex flex-col gap-space-3">
    <header class="flex items-center justify-between gap-space-3">
      <h4 class="text-tx-2 type-meta">Durations, on --ease-out</h4>
      <Button
        label="Play"
        onclick={() => playAll(MOVES)}
        size="sm"
        variant="outline"
      />
    </header>
    <ul class="flex flex-col gap-space-2">
      {#each MOVES as name (name)}
        <li class="flex items-center gap-space-3">
          <span class="flex w-40 flex-none flex-col">
            <Button
              align="row"
              label={`${short(name)} · ${millis(values.get(name))}ms`}
              onclick={() => move(name)}
              size="sm"
              variant="ghost"
            />
            <span class="px-space-2 text-tx-2 type-meta">{ROLE[name]}</span>
          </span>
          {@render track(name, name, "--ease-out", short(name))}
        </li>
      {/each}
    </ul>
    {#if durations.includes("--duration-loop")}
      <p class="text-tx-2 type-meta">
        loop · <span class="tabular-nums"
          >{millis(values.get("--duration-loop"))}ms</span
        >: {ROLE["--duration-loop"]}
      </p>
    {/if}
  </section>

  <section class="flex flex-col gap-space-3">
    <header class="flex items-center justify-between gap-space-3">
      <h4 class="text-tx-2 type-meta">Curves, over --duration-slow</h4>
      <Button
        label="Play all"
        onclick={() => playAll(curves)}
        size="sm"
        variant="outline"
      />
    </header>
    <ul class="flex flex-col gap-space-2">
      {#each curves as name (name)}
        {@const path = graph(values.get(name))}
        <li class="flex items-center gap-space-3">
          <span
            class="block size-12 flex-none rounded-sm p-space-1 ring ring-ui"
          >
            {#if path}
              <svg
                aria-hidden="true"
                class="size-full overflow-visible text-accent"
                viewBox="0 0 100 100"
              >
                <path
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  vector-effect="non-scaling-stroke"
                />
              </svg>
            {/if}
          </span>
          <span class="flex w-40 flex-none flex-col">
            <Button
              align="row"
              label={short(name)}
              onclick={() => move(name)}
              size="sm"
              variant="ghost"
            />
            <span class="px-space-2 text-tx-2 type-meta">{ROLE[name]}</span>
          </span>
          {@render track(name, "--duration-slow", name, short(name))}
        </li>
      {/each}
    </ul>
  </section>
</div>
