<script lang="ts">
  /**
   * The kit's Facts in a frame of its own (its states file's): a machine's
   * row with its facts beside its name, a run's facts with a figure and a
   * status word among them, and the same row narrowed, where the facts wrap
   * whole or give way on one line.
   */
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import Facts from "./facts.svelte";

  let {
    line = "wrap",
    narrow = false,
  }: {
    /** How the facts meet a short row: wrap whole, or hold one line. */
    line?: "wrap" | "one";
    /** The rows at a phone's narrowest column. */
    narrow?: boolean;
  } = $props();
</script>

<Elevated look="panel" class={narrow ? "w-56" : "w-sm"}>
  <ul class="m-0 flex list-none flex-col gap-space-3 p-space-3">
    <li class="flex min-w-0 flex-col gap-space-1">
      <span class="type-label text-tx">studio-mac</span>
      <Facts
        {line}
        facts={["macOS", "3 sessions running", "last synced 2 min ago"]}
      />
    </li>
    <li class="flex min-w-0 flex-col gap-space-1">
      <span class="type-label text-tx">Nightly dependency check</span>
      <Facts {line}>
        <span>Ran at 03:00</span>
        <span class="tabular-nums">$0.42</span>
        <span class="text-caution">Needs you</span>
      </Facts>
    </li>
    <li class="flex min-w-0 flex-col gap-space-1">
      <span class="type-label text-tx">Pricing page copy</span>
      <Facts
        {line}
        facts={[
          "Opened by Caw in cockpit",
          "4 files changed",
          "",
          null,
          "in review since Tuesday",
        ]}
      />
    </li>
  </ul>
</Elevated>
