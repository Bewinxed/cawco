<script lang="ts">
  /**
   * The app a session in the session pane's states file previews
   * (side-pane-live.svelte): its work, the sidebar's rows on the kit's
   * grid, drawn by the kit's own Sidebar parts as the rail composes them.
   * A page of its own: it draws whole as it loads, as a session's served
   * app does.
   */
  import SidebarFrame from "#lib/components/ui/sidebar/sidebar-frame.svelte";
  import { IconBox, IconDecisions, IconFiles } from "#lib/icons.js";
</script>

<svelte:head><title>Sidebar rows on the kit's grid</title></svelte:head>

<main class="flex min-h-dvh">
  <SidebarFrame
    current="cockpit"
    places={[
      { icon: IconBox, words: "Fleet", count: 7, live: true },
      { icon: IconDecisions, words: "Decisions", count: 2 },
      { icon: IconFiles, words: "Files" },
    ]}
    projects={[
      "cockpit",
      "caw-landing",
      "Northwind onboarding and billing migration",
      "agent-evals",
      "phone-app",
    ]}
  />
</main>
