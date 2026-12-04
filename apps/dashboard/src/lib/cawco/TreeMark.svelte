<script lang="ts" module>
  import type { StatusPair } from "@cawco/core/views";

  /**
   * What a row is doing, as its mark says it. `away`: its machine is not
   * there to answer (the board's `unknown`), so nothing it says is current.
   */
  export type MarkStatus = StatusPair | "idle" | "away";
</script>

<script lang="ts">
  /**
   * A tree row's mark: the 18px tile that leads every row a list nests rows
   * under (a session and its delegates, a project and its sessions, the
   * "N older" row), and the one place that says how many rows a parent has
   * and opens them. What stands on the tile at rest is the caller's (`face`:
   * a session's sprite, a project's folder, the history glyph).
   *
   * - A parent with a count: up to three shaded copies of the tile stand
   *   behind it as a deck, receding downward outside the 18px box, one a
   *   row under it; the tile shows the count in place of its face. The deck
   *   is away while its rows are out (app.css, by the group under the row):
   *   the children's marks leave from it and come back to it (motion/branch).
   * - A switch: under a fine pointer, and while its rows are open, what the
   *   tile shows gives way to a chevron. With `ontoggle` the mark's own hit
   *   area is the switch, and the rest of the row still does what the row
   *   does (a session row opens the session, a project row its page). A
   *   switch the caller names (`switchLabel`: a project's sessions) is there
   *   whatever its count. With `rowToggles` the row is the switch (the
   *   "N older" row, a button): the mark draws the same morph and takes no
   *   press of its own. A count that
   *   is the parent's own status (`countIsStatus`: a project's running
   *   sessions) stays on the tile while its rows are out.
   * - Working: the tile echoes. A copy of it grows from under the tile and
   *   fades, each working row in its list a beat after the one above
   *   (motion/echo `echoBeat`, on the list), three loops from when it took
   *   the status; then, and with reduced motion, a still dot in the live
   *   ink instead.
   * - Needs you, failed: a dot on the tile's top-right corner in that
   *   status's ink, the tile cut away round it so it reads on any hue. The
   *   failed dot is still; the needs-you dot echoes as a working tile does,
   *   on the same beat, three loops, then stands still. Idle, finished or
   *   no status: nothing.
   *
   * - `faceAlways`: the tile keeps its face whatever it holds (a project
   *   conversation's mark is Caw): no count and no chevron on it; the deck behind it and
   *   the nesting lines say there are rows, and the mark still opens them.
   *
   * The dot is decoration: the row says the status in its name. Nothing
   * here moves the tile, the row or the nesting lines that meet it.
   */
  import type { Snippet } from "svelte";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { IconChevronRightDuotone as ChevronIcon } from "#lib/icons.js";

  let {
    count = 0,
    open = false,
    ontoggle,
    rowToggles = false,
    countIsStatus = false,
    fill,
    status,
    noun = "delegate",
    switchLabel,
    faceAlways = false,
    echoKey,
    face,
  }: {
    /** The rows under it, at every depth. */
    count?: number;
    /** Its rows are out. */
    open?: boolean;
    /** Opens and folds them from the mark's own hit area. */
    ontoggle?: () => void;
    /** The row itself is the switch: the mark only draws the morph. */
    rowToggles?: boolean;
    /**
     * The count says something about the parent (a project's running
     * sessions), not how many rows are listed under it: it stays on the
     * tile while the rows are out, and the chevron shows only under a
     * pointer.
     */
    countIsStatus?: boolean;
    /** The tile's colour; without one the face stands bare, in muted ink. */
    fill?: string;
    status?: MarkStatus;
    /** What one row under it is, for the switch's name ("3 delegates"). */
    noun?: string;
    /**
     * The switch's name, when the caller says what it opens ("Show cockpit's
     * sessions"). With one and `ontoggle`, the mark is a switch at any count.
     */
    switchLabel?: string;
    /** What the tile shows when it has no count. */
    face: Snippet;
    /** The face stays on the tile with a count; the chevron never takes it. */
    faceAlways?: boolean;
    /**
     * Whose mark it is (a session's id): its echo is timed by that and its
     * status, not by its element (motion/echo), so the same mark drawn again
     * (a regroup) does not beat again once it has rested.
     */
    echoKey?: string;
  } = $props();

  /**
   * Each dot's ink, the status role it says (theme.css): the ink must name a
   * role that exists, or the dot paints nothing while its hole is still cut
   * (the Flexoki cutover renamed `--color-status-*-glyph` to these).
   */
  const DOT_INK = {
    live: "var(--color-live)",
    attn: "var(--color-needs)",
    fail: "var(--color-danger)",
  } as const;
  const dot = $derived(
    status === "live" || status === "attn" || status === "fail"
      ? status
      : undefined
  );
  const has = $derived(count > 0);
  /** Its own hit area opens and folds its rows. */
  const switches = $derived(
    Boolean(ontoggle) && (has || switchLabel !== undefined)
  );
  /** Rows hang under it: it draws the chevron its face gives way to. */
  const parent = $derived(has || rowToggles || switches);
  /** The tile has room for two figures; a count past them says so ("99+"). */
  const shown = $derived(count >= 100 ? "99+" : String(count));
  const label = $derived(
    switchLabel ??
      `${open ? "Hide" : "Show"} ${count} ${noun}${count === 1 ? "" : "s"}`
  );

  /**
   * The switch's press is its own and never the row's link's (it sits inside
   * it, so it is a button by role: a <button> cannot nest in an <a>).
   */
  function toggle(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    ontoggle?.();
  }
</script>

<!-- The lead slot's box (18px; --mark-size where a list sets its own): the
     scene its deck recedes in. Over the nesting arm that ends at the tile
     (.kit-tree-line, z-index 1): the arm runs under the mark, never across it.
     A step up while its rows are out (--mark-level): their marks start and
     end their ride under it (app.css, motion/branch). No tile: the face
     stands bare in the slot, in the muted ink (a row that is no session or
     project: "N older"). The dot's ink is its status's (--dot). What its
     parts take from what happens inside it, the mark hands down from its
     own `:has()` (design.css, beside .kit-tree-line): its hit held down
     (`--mark-press`, the tile's press) and, live, its echo beating
     (`--beat-mask`, `--beat-dot`). Asked of the mark
     from each part instead (`:is([data-tree-mark]:has(…) *)`), the `:has()`
     stood outside the rule's subject, where Blink's one shared invalidation
     set restyles a whole subtree under every anchor on the page
     (apps/dashboard/scripts/has-subject-check.ts). -->
<span
  data-tree-mark
  class="group/mark relative z-(--mark-z) inline-block size-(--size) flex-none text-bg data-bare:text-tx-2"
  data-box
  data-bare={fill ? undefined : ""}
  data-dot={dot}
  data-face-always={faceAlways || undefined}
  data-has={has || undefined}
  data-open={(parent && open) || undefined}
  data-status-count={countIsStatus ? "" : undefined}
  data-switch={switches || rowToggles ? "" : undefined}
  style:--dot={dot ? DOT_INK[dot] : undefined}
  style:--fill={fill}
  style:--n={Math.min(
    count,
    /* @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows */ 3
  )}
  style:--size="var(--mark-size, var(--spacing-space-4))"
  style:--mark-z="var(--mark-level, 2)"
>
  {#if has}
    <!-- The deck: the tile's copies behind it. Card i stands i places back
         (1 nearest), the tile scaled by 1 - --deck-shrink x its place about
         a point under the tile (the deck's vanishing point), so it shows
         --deck-step below the one in front; a card with no row to stand for
         is not drawn. A plain scale, drawn with the row: receding in z
         through a perspective put the same card in the same place, but each
         card, each deck and each mark was then a layer of its own on the
         compositor, and every tile over them one more. -->
    <span
      aria-hidden="true"
      data-tree-mark-deck
      class="pointer-events-none absolute inset-0"
      data-deck={Math.min(
        count,
        /* @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows */ 3
      )}
    >
      {#each [1, 2, 3] as i (i)}
        <span
          data-slot="tree-mark-card"
          class="absolute inset-0 origin-(--card-origin) transform-(--card-scale) overflow-hidden rounded-xs bg-(--fill) bg-mark-overlay opacity-(--card-seen) before:absolute before:inset-x-0 before:top-0 before:z-1 before:h-(--cast-h) before:translate-y-(--cast-y) before:bg-linear-to-b before:to-transparent before:from-mark-deck-cast after:absolute after:inset-0 after:bg-mark-deck-shade after:opacity-(--shade-seen)"
          style:--i={i}
          style:--p="max(0, calc(var(--n) - var(--i) + 1))"
          style:--shade-seen="calc(var(--p) * 0.2)"
          style:--cast-h="calc(var(--deck-step) * 1.5)"
          style:--cast-y={"calc((var(--size) - var(--deck-step) - var(--size) * var(--deck-shrink) * var(--p)) / (1 - var(--deck-shrink) * var(--p)))"}
          style:--card-seen="clamp(0, calc(var(--n) - var(--i) + 1), 1)"
          style:--card-origin={"50% calc(var(--size) + var(--deck-step) / var(--deck-shrink))"}
          style:--card-scale="scale(calc(1 - var(--deck-shrink) * var(--p)))"
        ></span>
      {/each}
    </span>
  {/if}
  <!-- What the tile shows: its face, or its count, and the chevron either
       gives way to. The echo is the bare tile: only what grows past the
       tile is ever seen of it. Both stay in the tile and give way to one
       another on the house's glyph swap (design.css `swap-move`,
       `swap-gone`, `swap-shown`), by transitions, so a pointer that turns
       back mid-way turns them with it: on the compositor, the slide only
       where motion is welcome.
       The chevron's turn and the tile's press are registered numbers. Open, the chevron stands in the face's
       place, unless the count is the parent's own status (`countIsStatus`):
       then only a pointer brings it. With a dot the face is cut away round
       it: a hole in its mask, filled while a working mark's echo beats
       (motion/echo's `data-beating`), when its dot is away too. A tile
       showing its count is flat, its hue alone: the sheen is for faces, and
       the figures hold 4.5:1 on the flat hue (DESIGN.md, Tree mark). -->
  <span
    data-slot="tile"
    aria-hidden="true"
    class={[
      "absolute inset-0 grid place-items-center rounded-xs bg-(--fill) group-data-bare/mark:bg-transparent group-data-bare/mark:bg-none group-data-dot/mark:mask-(--hole-mask) motion-safe:scale-(--mark-press) motion-safe:transition-[scale] motion-safe:duration-(--duration-base) motion-safe:ease-out",
      !(has && !faceAlways) && "bg-mark-overlay",
    ]}
    style:--hole={dot
      ? "calc(calc(var(--spacing) * 1.5) / 2 + calc(var(--spacing) * 0.375))"
      : undefined}
    style:--hole-mask={"var(--beat-mask, radial-gradient(circle at 100% 0, transparent calc(var(--hole) - calc(1px / 4)), var(--color-tx) calc(var(--hole) + calc(1px / 4))))"}
  >
    <span
      data-slot="tree-mark-rest"
      style:--icon-swap-dur="var(--duration-fast)"
      class="col-start-1 row-start-1 inline-grid swap-move place-items-center group-hover/mark:group-data-switch/mark:group-not-data-face-always/mark:swap-gone group-data-open/mark:group-not-data-status-count/mark:group-not-data-face-always/mark:swap-gone"
    >
      {#if has && !faceAlways}
        <!-- The count's box is fixed, and the morph (which animates its own
             box's width and height) is contained in it: nothing outside it
             is laid out as the figure changes, and 9 to 10 stays centred. -->
        <span
          data-slot="num"
          class="inline-grid h-lh w-ch-2 place-items-center leading-none contain-layout contain-size type-meta num data-past:scale-75"
          data-past={count >= 100 || undefined}><MorphText text={shown} /></span
        >
      {:else}
        {@render face()}
      {/if}
    </span>
    {#if parent && !faceAlways}
      <span
        data-slot="chev"
        style:--icon-swap-dur="var(--duration-fast)"
        class="swap-gone col-start-1 row-start-1 inline-grid size-icon-sm swap-move place-items-center group-hover/mark:group-data-switch/mark:group-not-data-face-always/mark:swap-shown group-data-open/mark:group-not-data-status-count/mark:group-not-data-face-always/mark:swap-shown"
        ><!-- Open, the chevron points down at the rows. --><ChevronIcon
          aria-hidden="true"
          class={[
            "size-full motion-safe:transition-[rotate] motion-safe:duration-(--duration-base) motion-safe:ease-out",
            open && "rotate-90",
          ]}
        /></span
      >
    {/if}
  </span>
  <!-- The skin: a child's tile wears its parent's card (--p its place,
       --pfill the parent's colour) as it leaves the deck, and sheds it on
       its way to its row (motion/branch). Unseen at rest. -->
  <span
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 overflow-hidden rounded-xs bg-(--skin-fill) bg-mark-overlay opacity-0 before:absolute before:inset-x-0 before:top-0 before:z-1 before:h-(--cast-h) before:translate-y-(--cast-y) before:bg-linear-to-b before:to-transparent before:from-mark-deck-cast after:absolute after:inset-0 after:bg-mark-deck-shade after:opacity-(--shade-seen)"
    data-ride-skin
    style:--p="1"
    style:--shade-seen="calc(var(--p) * 0.2)"
    style:--cast-h="calc(var(--deck-step) * 1.5)"
    style:--cast-y={"calc((var(--size) - var(--deck-step) - var(--size) * var(--deck-shrink) * var(--p)) / (1 - var(--deck-shrink) * var(--p)))"}
    style:--skin-fill="var(--pfill, var(--fill))"
  ></span>
  {#if dot}
    <!-- The status dot, for a row that needs you or has failed: a circle
         centred on the tile's top-right corner, half of it out of the tile,
         over the tile, its count and its deck. The tile is cut away round it
         (--status-dot-cut wide) rather than ringed in a surface colour: what
         shows in the cut is whatever the row stands on, so the dot reads on
         every tile hue and over the hover and selected washes alike. The cut
         is a hole in the face's mask; the tile's box and what it holds stay
         where they are. -->
    <span
      data-slot="dot"
      aria-hidden="true"
      class="pointer-events-none absolute top-(--dot-off) right-(--dot-off) z-5 size-1.5 rounded-pill bg-(--dot)"
      style:--dot-off="calc(calc(var(--spacing) * 1.5) / -2)"
    ></span>
  {/if}
  {#if status === "live"}
    <!-- Last of what the mark draws, in a box cut to the outside of the
         tile and its deck. The echo: a copy of the tile that grows from it
         and fades, on its list's beat (motion/echo), seen only outside the
         tile and its deck. It is under them by shape, not by order. The
         browser runs the echo on a layer of its own, and whatever is drawn
         after a moving layer and might touch it is put on a layer too: drawn
         first, under the tile, the echo took the tile onto one, every mark
         down the rail after it into the same one, and the pane behind them.
         So it is the last thing the mark draws, in a box as large as it ever
         grows (--echo-scale, to the pixel above), and the box is cut: the
         tile's own rounded square is a hole in it, and so is the band of
         each card that shows under the tile (--n of them, none while the
         deck is away, --deck-away). The hole stands still; only the echo
         inside moves. Last in order means over the switch too (`hit`,
         z-index 4), which takes the presses through it. -->
    <span
      aria-hidden="true"
      data-tree-mark-echo-box
      class="pointer-events-none absolute -inset-(--reach) z-5 clip-path-(--echo-cut)"
      style:--reach={"round(up, calc(var(--size) * (var(--echo-scale) - 1) / 2), 1px)"}
      style:--r="var(--radius-xs)"
      style:--side="calc(var(--size) - 2 * var(--r))"
      style:--foot="calc(var(--reach) + var(--size))"
      style:--cards="calc(var(--n, 0) * (1 - var(--deck-away, 0)))"
      style:--echo-cut={"shape(evenodd from 0 0, hline to 100%, vline to 100%, hline to 0, close, move to calc(var(--reach) + var(--r)) var(--reach), hline by var(--side), arc by var(--r) var(--r) of var(--r) cw, vline by var(--side), arc by calc(-1 * var(--r)) var(--r) of var(--r) cw, hline by calc(-1 * var(--side)), arc by calc(-1 * var(--r)) calc(-1 * var(--r)) of var(--r) cw, vline by calc(-1 * var(--side)), arc by var(--r) calc(-1 * var(--r)) of var(--r) cw, close, move to calc(var(--reach) + var(--size) * var(--deck-shrink) / 2) var(--foot), hline by calc(var(--size) * (1 - var(--deck-shrink))), vline by calc(var(--deck-step) * min(1, var(--cards))), hline by calc(-1 * var(--size) * (1 - var(--deck-shrink))), close, move to calc(var(--reach) + var(--size) * var(--deck-shrink)) calc(var(--foot) + var(--deck-step) * min(1, var(--cards))), hline by calc(var(--size) * (1 - 2 * var(--deck-shrink))), vline by calc(var(--deck-step) * (min(2, var(--cards)) - min(1, var(--cards)))), hline by calc(-1 * var(--size) * (1 - 2 * var(--deck-shrink))), close, move to calc(var(--reach) + var(--size) * var(--deck-shrink) * 1.5) calc(var(--foot) + var(--deck-step) * min(2, var(--cards))), hline by calc(var(--size) * (1 - 3 * var(--deck-shrink))), vline by calc(var(--deck-step) * (min(3, var(--cards)) - min(2, var(--cards)))), hline by calc(-1 * var(--size) * (1 - 3 * var(--deck-shrink))), close)"}
    >
      <span
        data-slot="tile"
        class="absolute inset-(--reach) grid place-items-center rounded-xs bg-(--fill) bg-mark-overlay opacity-0 group-data-bare/mark:bg-transparent group-data-bare/mark:bg-none"
        data-echo
        data-echo-key={echoKey}
        data-echo-status={status}
      ></span>
    </span>
  {:else if status === "attn"}
    <!-- The dot's echo, on its list's beat with the working tiles. Over the
         dot it is the dot's own colour, so it needs no cut. Unseen until its
         beat (motion/echo). -->
    <span
      data-ping
      data-slot="dot"
      aria-hidden="true"
      class="pointer-events-none absolute top-(--dot-off) right-(--dot-off) z-5 size-1.5 rounded-pill bg-(--dot) opacity-0"
      data-echo
      data-echo-key={echoKey}
      data-echo-status={status}
      style:--dot-off="calc(calc(var(--spacing) * 1.5) / -2)"
    ></span>
  {/if}
  {#if switches}
    <!-- The switch: over the tile, the dot's overhang round it and the deck
         under it, and never past the gap to the next row (--mark-hit-max,
         the room a row leaves under its mark plus the gap between rows), so
         it takes no press meant for the row below. --reach is how far the
         dot stands out of the tile. Under a finger it is the kit's touch
         target (.touch-hit, up to 44px, centred on the tile), stopped where a
         tap would be the row's own or the next row's: sideways at the name
         (--mark-hit-gap), up and down at the midpoint of the gap between
         rows (--mark-hit-max, less half that gap). -->
    <!-- biome-ignore lint/a11y/useSemanticElements: it sits inside the row's link, and a <button> cannot nest in an <a>. -->
    <span
      data-slot="hit"
      aria-expanded={open}
      aria-label={label}
      class="touch-hit absolute -inset-x-(--reach) -top-(--reach) bottom-(--hit-foot) z-4 rounded-xs focus-inset select-none touch-callout-none coarse:-bottom-(--reach) coarse:hit-gap-x-(--hit-stop-x) coarse:hit-gap-y-(--hit-stop-y)"
      style:--reach="calc(calc(var(--spacing) * 1.5) / 2)"
      style:--hit-max={"var(--mark-hit-max, calc(var(--spacing-space-1) + var(--spacing-space-1)))"}
      style:--hit-foot={"calc(-1 * min(var(--n) * var(--deck-step) + var(--reach), var(--hit-max)))"}
      style:--hit-stop-x={"calc(2 * (var(--mark-hit-gap, var(--spacing-space-2)) - var(--reach)))"}
      style:--hit-stop-y={"calc(2 * (var(--hit-max) - var(--spacing-space-1) / 2 - var(--reach)))"}
      onclick={toggle}
      onkeydown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          toggle(event);
        }
      }}
      role="button"
      tabindex="0"
    ></span>
  {/if}
</span>
