<script lang="ts">
  /**
   * A project's mark: the tree mark (TreeMark) with the folder as its face,
   * bare, in the muted ink, as every glyph on the rail stands. Its count is the sessions running in it: a status
   * of the project, not the rows listed under it. Bare, the folder stays
   * (TreeMark draws a count only on a tile); the count names the switch
   * and the row's words say it to a screen reader.
   * On the sidebar's Projects a project is one row, the link to its page,
   * and its mark is the switch that unfolds the sessions it counts under
   * that row (`ontoggle`), as a session's mark unfolds its delegates; on
   * Recent grouped by project it is the group's parent, a link to the
   * project's page too, and its mark is the switch that folds the sessions
   * listed under it (`ontoggle`, `holds: "sessions"`). The group of
   * sessions in no project has no page: its row is the switch
   * (`rowToggles`). A group's mark there stands as its folder at rest, in
   * the project's hue where it has one (`hue`), and gives way to the
   * chevron only while its row is reached (`chevronOnReach`, TreeMark).
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { IconFolder } from "#lib/icons.js";
  import { MARK_INK, type MarkHue } from "./mark";
  import TreeMark from "./TreeMark.svelte";

  let {
    name,
    count = 0,
    open = false,
    rowToggles = false,
    ontoggle,
    holds = "running",
    hue,
    chevronOnReach = false,
    status,
  }: {
    /** The project's name. */
    name: string;
    /** The sessions running in it. */
    count?: number;
    /** Rows hang under it and are out. */
    open?: boolean;
    /** The row is the switch that folds the rows under it: the mark draws the morph. */
    rowToggles?: boolean;
    /** Unfolds and folds the rows under it from the mark's own hit area. */
    ontoggle?: () => void;
    /** What its switch unfolds: its running sessions (Projects), or the sessions listed under it (Recent's group). */
    holds?: "running" | "sessions";
    /** The project's hue: its folder is inked in it. */
    hue?: MarkHue;
    /** The folder at rest, open or folded; the chevron only while its row is reached. */
    chevronOnReach?: boolean;
    /** A session folded away under it failed, or needs the person: its dot (TreeMark). */
    status?: "attn" | "fail";
  } = $props();

  const switchLabel = $derived.by(() => {
    if (rowToggles) {
      return `${open ? "Hide" : "Show"} ${name}`;
    }
    if (ontoggle && holds === "sessions") {
      return open
        ? sidebarWords.hideSessions(name)
        : sidebarWords.showSessions(name);
    }
    if (ontoggle) {
      return open
        ? sidebarWords.hideRunning(name)
        : sidebarWords.showRunning(name);
    }
  });
</script>

<TreeMark
  {chevronOnReach}
  {count}
  countIsStatus
  {ontoggle}
  {open}
  {rowToggles}
  {status}
  {switchLabel}
>
  {#snippet face()}
    <IconFolder
      aria-hidden="true"
      class={["size-icon-16", hue && MARK_INK[hue]]}
    />
  {/snippet}
</TreeMark>
