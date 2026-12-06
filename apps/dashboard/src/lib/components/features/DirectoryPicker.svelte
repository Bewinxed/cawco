<script lang="ts" module>
  import type { Bounded } from "@cawco/core/bounded";
  import type { FsEntry } from "@cawco/core/protocol";
  import { unhandled } from "@cawco/core/unhandled";
  import { failureWords } from "#lib/platform/hub-read.js";

  /** Where the picker reads a machine's folders: the fleet's socket, or an artifact tab's own. */
  export interface FolderReader {
    /** A folder's entries, over the `fs` verb; `unanswered` when the machine did not answer in time. */
    list: (machineId: string, path: string) => Promise<Bounded<FsEntry[]>>;
    /** Where the machine was working last: the folder the picker opens on. */
    recent: (machineId: string) => string | null;
    /** The sentence for a listing `machineId` did not answer in time. */
    unanswered: (
      machineId: string,
      missed: Extract<Bounded<FsEntry[]>, { kind: "unanswered" }>
    ) => string;
  }
</script>

<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { waitWords } from "@cawco/core/words/waits";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import pickersDirectoryRowsBones from "#lib/components/ui/skeleton/bones/pickers-directory-rows.bones.json";
  import pickersDirectoryRowsEmptyBones from "#lib/components/ui/skeleton/bones/pickers-directory-rows.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  /** Walks a machine's filesystem over the `fs` verb so a cwd can be picked, not typed. */
  import { IconArrowUp, IconCheck, IconFolder } from "#lib/icons.js";
  import {
    dur,
    easeDrawer,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import DirectoryRows from "./DirectoryRows.svelte";

  let {
    machineId,
    value,
    onSelect,
    folders,
  }: {
    machineId: string;
    value: string;
    onSelect: (path: string) => void;
    folders: FolderReader;
  } = $props();

  let open = $state(false);
  let path = $state("/");
  let entries = $state<FsEntry[]>([]);
  let loading = $state(false);
  let errorMessage = $state<string | null>(null);
  /**
   * Which way the last move went: into a folder (1), up a level (-1), or
   * nowhere (0, the listing the panel opens on).
   */
  let direction = $state<-1 | 0 | 1>(0);

  /**
   * A folder's listing arrives from the side it lies on: entering a folder
   * slides it in from 8% to the right, going up a level from 8% to the left,
   * over --duration-slow on the drawer curve, fading in as it comes. The listing
   * it replaces goes at once. With reduced motion, the fade alone.
   */
  function drill(_node: Element, from: -1 | 0 | 1) {
    if (from === 0) {
      return { duration: 0 };
    }
    const travel = motionOk.current ? from * 8 : 0;
    return {
      duration: dur("--duration-slow"),
      easing: easeDrawer,
      css: (t: number, u: number) =>
        `opacity: ${t}; transform: translateX(${(u * travel).toFixed(2)}%)`,
    };
  }

  /** Only lives while the panel is open — a directory may have changed by the next visit. */
  const cache = new Map<string, FsEntry[]>();

  const TRAILING_SLASHES = /(?!^)\/+$/u;

  const dirs = $derived(
    entries
      .filter((entry) => entry.kind === "dir" && !entry.name.startsWith("."))
      .sort((a, b) => a.name.localeCompare(b.name))
  );

  const parent = $derived(
    path === "/" ? null : path.replace(/\/[^/]+$/u, "") || "/"
  );

  const join = (dir: string, name: string) =>
    dir === "/" ? `/${name}` : `${dir}/${name}`;

  /** Whatever the field already says, else where this machine was working last. */
  function seed(): string {
    if (value.startsWith("/")) {
      return trim(value);
    }
    return trim(folders.recent(machineId) ?? "/");
  }

  /** Typed cwds arrive with trailing slashes; `parent` and `join` assume none. */
  const trim = (dir: string) => dir.replace(TRAILING_SLASHES, "");

  async function go(next: string, way: -1 | 0 | 1) {
    direction = way;
    path = next;
    errorMessage = null;
    const cached = cache.get(next);
    if (cached) {
      entries = cached;
      return;
    }
    loading = true;
    try {
      const read = await folders.list(machineId, next);
      // A faster click already moved on; that listing wins.
      switch (read.kind) {
        case "answered":
          cache.set(next, read.value);
          if (path !== next) {
            return;
          }
          entries = read.value;
          break;
        case "unanswered":
          if (path !== next) {
            return;
          }
          entries = [];
          errorMessage = folders.unanswered(machineId, read);
          break;
        default:
          unhandled("read", read);
      }
    } catch (err) {
      if (path !== next) {
        return;
      }
      entries = [];
      errorMessage = failureWords(err);
    } finally {
      loading = false;
    }
  }

  function collapse() {
    open = false;
    cache.clear();
  }

  function toggle() {
    if (open) {
      collapse();
      return;
    }
    open = true;
    detach(go(seed(), 0), "go");
  }

  function use() {
    onSelect(path);
    collapse();
  }

  /** Where this skeleton stands: its last-seen shape is kept under it. */
  const PICKERS_DIRECTORY_ROWS_SLOT = "pickers:directory-rows";
</script>

<svelte:window
  onkeydown={(event: KeyboardEvent) => {
    if (open && event.key === "Escape") {
      collapse();
    }
  }}
/>

<Collapsible.Root onOpenChange={toggle} {open}>
  <Collapsible.Trigger look="fold">
    <IconFolder class="size-icon-md" />
    <span>Browse</span>
  </Collapsible.Trigger>

  <Collapsible.Content>
    <div class="mt-2 flex flex-col gap-2 border-t border-ui-2 pt-2">
      <div class="flex items-center gap-2">
        <Button
          aria-label="Parent directory"
          disabled={!parent}
          onclick={() => parent && go(parent, -1)}
          size="icon-xs"
          variant="ghost"
        >
          <IconArrowUp />
        </Button>
        <span class="truncate type-code leading-sm text-tx-2" title={path}
          >{path}</span
        >
      </div>

      <div class="max-h-56 overflow-y-auto overflow-x-hidden">
        {#key path}
          <div in:drill={direction}>
            {#if errorMessage && !loading}
              <span
                data-slot="block"
                class="block px-2 py-space-1 type-meta text-red"
                >{errorMessage}</span
              >
            {:else}
              <SkeletonOf
                label={waitWords.directory}
                count={dirs.length}
                {loading}
                bones={pickersDirectoryRowsBones}
                empty={pickersDirectoryRowsEmptyBones}
                place={PICKERS_DIRECTORY_ROWS_SLOT}
                typical={{ count: 3 }}
              >
                <DirectoryRows
                  {dirs}
                  onpick={(name) => go(join(path, name), 1)}
                />
              </SkeletonOf>
            {/if}
          </div>
        {/key}
      </div>

      <div class="flex justify-end">
        <Button variant="primary" onclick={use} size="xs">
          <IconCheck />
          <span>Use this directory</span>
        </Button>
      </div>
    </div>
  </Collapsible.Content>
</Collapsible.Root>
