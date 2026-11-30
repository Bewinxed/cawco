<script lang="ts">
  /**
   * A row's state in a frame of its own (its states file's): the machine
   * list and the session card the kit's skeletons stand for
   * (skeleton-pieces), one over the other, at a list's measure, as the
   * skeleton's own frame stands them (skeleton-of-live), so each row's name
   * and line show beside its state, as the real list shows them.
   */
  import SkeletonPieces, {
    type PieceMachine,
  } from "../skeleton/skeleton-pieces.svelte";

  /** Four machines, one in each state a row says. */
  const FLEET: PieceMachine[] = [
    {
      name: "build-box",
      meta: "Linux · 3 sessions running",
      badge: "Live",
      icon: "server",
      state: "live",
    },
    {
      name: "studio-mac",
      meta: "macOS · nothing running",
      badge: "Idle",
      icon: "server",
      state: "idle",
    },
    {
      name: "cloud-runner",
      meta: "Linux · last seen 2 hours ago",
      badge: "Away",
      icon: "server",
      state: "away",
    },
    {
      name: "nimbus-build-02",
      meta: "Linux · a session asks for you",
      badge: "Needs you",
      icon: "server",
      state: "needs",
    },
  ];

  let {
    machines = FLEET,
    stateLook,
  }: {
    /** The list's machines: four, one in each state a row says. */
    machines?: PieceMachine[];
    stateLook: "glyph" | "centred" | "split";
  } = $props();
</script>

<div class="flex w-sm max-w-full flex-col gap-space-4">
  <SkeletonPieces {machines} piece="rows" {stateLook} />
  <SkeletonPieces piece="card" {stateLook} />
</div>
