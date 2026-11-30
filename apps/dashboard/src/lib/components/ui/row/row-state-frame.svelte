<script lang="ts">
  /**
   * A row's state in a frame of its own (its states file's): the machine
   * list and the session card the kit's skeletons stand for
   * (skeleton-pieces), one over the other, at the fleet list's measure on a
   * desk (Home's `max-w-measure`), as the
   * skeleton's own frame stands them (skeleton-of-live), so each row's name
   * and line show beside its state, as the real list shows them.
   */
  import SkeletonPieces, {
    type PieceMachine,
    type PieceSession,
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

  /** The same four in German, where a state's word runs longest ("Needs you", "Braucht dich"). */
  const GERMAN = [
    { meta: "Linux · 3 Sitzungen laufen", badge: "Aktiv" },
    { meta: "macOS · nichts läuft", badge: "Bereit" },
    { meta: "Linux · zuletzt vor 2 Stunden", badge: "Abwesend" },
    { meta: "Linux · eine Sitzung fragt nach dir", badge: "Braucht dich" },
  ];
  const FLEET_DE: PieceMachine[] = FLEET.map((machine, k) => ({
    ...machine,
    ...GERMAN[k],
  }));

  const SESSION: Record<"en" | "de", PieceSession> = {
    en: {
      title: "Deploy the hub to build-box",
      status: "Working",
      summary: "Started 2 min ago by Caw on main, 3 files changed so far.",
    },
    de: {
      title: "Den Hub auf build-box ausrollen",
      status: "Arbeitet",
      summary:
        "Vor 2 Min. von Caw auf main gestartet, bisher 3 Dateien geändert.",
    },
  };

  let {
    lang = "en",
    stateLook,
  }: {
    /** The words' language: English, or German, whose words run longest. */
    lang?: "en" | "de";
    stateLook: "glyph" | "centred" | "split" | "badges" | "asks";
  } = $props();
</script>

<div class="flex w-full max-w-measure flex-col gap-space-4" {lang}>
  <SkeletonPieces
    machines={lang === "de" ? FLEET_DE : FLEET}
    piece="rows"
    {stateLook}
  />
  <SkeletonPieces piece="card" session={SESSION[lang]} {stateLook} />
</div>
