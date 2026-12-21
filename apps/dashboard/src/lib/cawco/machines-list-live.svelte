<script lang="ts" module>
  import { seedSidebar } from "./sidebar-fixture";

  // The sidebar's fleet, once a page; the story then holds its own machines.
  seedSidebar();
</script>

<script lang="ts">
  /**
   * The machines (MachinesList) where the app draws them, over the sidebar's
   * fleet (sidebar-fixture.ts), whose machines the story holds: `card`, the
   * machines card opened over the real Shell; `fleet`, the Fleet page on the
   * Shell's content ground; `sidebar`, the rail on a desk and its sheet on a
   * phone, scrolled to its machines.
   */
  import { barGlass } from "./bar-glass.svelte";
  import ShellScreen from "./fixtures/shell-screen.svelte";
  import Home from "./home/Home.svelte";

  let {
    at,
    details = false,
  }: {
    at: "card" | "fleet" | "sidebar";
    /** Every problem's Show details pressed. */
    details?: boolean;
  } = $props();

  /** Presses each problem's Show details once, as it is drawn. */
  const unfolded = (frame: HTMLElement) => {
    const pressed = new WeakSet<HTMLElement>();
    const mounts = new MutationObserver(() => {
      for (const button of frame.querySelectorAll<HTMLElement>(
        '[data-problem] [aria-expanded="false"]'
      )) {
        if (!pressed.has(button)) {
          pressed.add(button);
          button.click();
        }
      }
    });
    mounts.observe(frame, { childList: true, subtree: true });
    return () => mounts.disconnect();
  };

  /** The card opened with no control of its own to stand on. */
  const opened = () => {
    barGlass.show("machines", null);
    return () => barGlass.shut();
  };

  /** Scrolls each sidebar to its machines as they are drawn. */
  const toMachines = (frame: HTMLElement) => {
    const scroll = () => {
      for (const part of frame.querySelectorAll('[aria-label="Machines"]')) {
        const box = part.closest('[data-slot="sidebar-content"]');
        box?.scrollTo({ top: box.scrollHeight });
      }
    };
    const mounts = new MutationObserver(scroll);
    mounts.observe(frame, { childList: true, subtree: true });
    scroll();
    return () => mounts.disconnect();
  };
</script>

{#if at === "fleet"}
  <div
    class="flex h-190 min-w-0 flex-col overflow-y-auto fold-room-0 ground-here contain-layout"
  >
    <Home variant="page" wide />
  </div>
{:else}
  <div
    class="contents"
    {@attach details && unfolded}
    {@attach at === "card" ? opened : toMachines}
  >
    <ShellScreen
      opens={at === "sidebar" ? '[data-slot="burger"]' : undefined}
    />
  </div>
{/if}
