<script lang="ts">
  /**
   * Every changed file's diff in one scroll: Pierre's CodeView on the house
   * theme, which draws only what is near the view, a file's head pinned
   * while its diff passes under it (ChangedHead). It says which file it
   * stands at (`review.current`) and goes where it is sent: a file
   * (`goTo`), the next or the previous change or file (`step`).
   */
  import { detach } from "@cawco/core/detach";
  import type { FolderChangedFile } from "@cawco/core/session/controls";
  import type {
    CodeView,
    CodeViewDiffItem,
    FileDiffLoadedFiles,
    FileDiffMetadata,
  } from "@pierre/diffs";
  import { getAllContexts, mount, unmount, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import { languageOf } from "#lib/components/features/diff-language.js";
  import type { DrawnFile } from "#lib/components/features/diff-theme.svelte.js";
  import { IsCoarsePointer } from "#lib/hooks/is-mobile.svelte.js";
  import ChangedHead, { headHeight } from "./ChangedHead.svelte";
  import { fileSides } from "./changes.svelte";
  import type { ChangesLibrary } from "./changes-library";
  import type { ChangesReview } from "./changes-review.svelte";

  let {
    instanceId,
    library,
    review,
    folders,
    split,
    foot,
  }: {
    instanceId: string;
    library: ChangesLibrary;
    review: ChangesReview;
    /** Each head says its file's folder under its name: no tree stands beside. */
    folders: boolean;
    /** The old text and the new stand side by side. */
    split: boolean;
    /** The room under the last diff, in px: what floats over the foot. */
    foot: number;
  } = $props();

  const coarse = new IsCoarsePointer();
  const height = $derived(headHeight(folders, coarse.current));
  const context = getAllContexts();

  let view = $state.raw<CodeView<undefined, undefined>>();

  /* ------------------------------------------------------------ the heads */

  /**
   * A head in use or at rest, drawn for whichever file comes into view and
   * kept as it leaves: as many as the view holds at once, however many files
   * there are, and a scroll makes none.
   */
  interface Head {
    at: { path: string };
    box: HTMLElement;
    drawn: ReturnType<typeof mount>;
  }
  const using = new Map<string, Head>();
  const resting: Head[] = [];

  /** A head for file `path`: one at rest, or one more. */
  function headFor(path: string): Head {
    const rested = resting.pop();
    if (rested) {
      rested.at.path = path;
      return rested;
    }
    const at = $state({ path });
    const box = document.createElement("div");
    box.slot = library.headSlot;
    const drawn = mount(ChangedHead, {
      context,
      props: { folder: () => folders, head: at, height: () => height, review },
      target: box,
    });
    return { at, box, drawn };
  }

  /** Puts a head on each file the list has drawn, and rests those of the files it drew no more. */
  function putHeads(files: readonly DrawnFile[]): void {
    const now = new Set(files.map(({ id }) => id));
    for (const [path, head] of using) {
      if (!now.has(path)) {
        head.box.remove();
        using.delete(path);
        resting.push(head);
      }
    }
    for (const { element, id } of files) {
      const head = using.get(id) ?? headFor(id);
      using.set(id, head);
      if (head.box.parentNode !== element) {
        element.append(head.box);
      }
    }
  }

  function endHeads(): void {
    for (const { drawn } of [...using.values(), ...resting]) {
      detach(unmount(drawn), "unmount a file's head");
    }
    using.clear();
    resting.length = 0;
  }

  /* ------------------------------------------------------------ the files */

  /** Each file as the list was last given it, by path. */
  const items = new Map<string, { item: CodeViewDiffItem; patch: string }>();

  /** `file`'s patch, read: its name and language are the hub's word of it, as a patch's header quotes a name. */
  function diffOf(file: FolderChangedFile): FileDiffMetadata {
    const read = library.processFile(file.patch, {
      cacheKey: `${file.path}:${file.digest}`,
      isGitDiff: true,
    });
    if (!read) {
      throw new Error(`The patch of ${file.path} could not be read.`);
    }
    return {
      ...read,
      name: file.path,
      ...(file.from ? { prevName: file.from } : {}),
      lang: languageOf(file.path),
    };
  }

  /** `file` as the list draws it: the same item while nothing of it moved, its next version once something has. */
  function itemOf(file: FolderChangedFile): CodeViewDiffItem {
    const was = items.get(file.path);
    const collapsed = review.isFolded(file);
    if (was?.patch === file.patch && was.item.collapsed === collapsed) {
      return was.item;
    }
    const item: CodeViewDiffItem = {
      collapsed,
      fileDiff: was?.patch === file.patch ? was.item.fileDiff : diffOf(file),
      id: file.path,
      type: "diff",
      version: (was?.item.version ?? 0) + 1,
    };
    items.set(file.path, { item, patch: file.patch });
    return item;
  }

  /** The whole text of a file's two sides, read once a person opens the lines its patch leaves out. */
  async function wholeOf(diff: FileDiffMetadata): Promise<FileDiffLoadedFiles> {
    const sides = await fileSides(instanceId, {
      from: diff.prevName,
      path: diff.name,
    });
    if (sides.binary) {
      throw new Error(`${diff.name} is binary now.`);
    }
    const { lang, name } = diff;
    return {
      newFile: { contents: sides.after, lang, name },
      oldFile: { contents: sides.before, lang, name },
    };
  }

  /* ------------------------------------------------------- where it stands */

  /**
   * Where the person was last sent, while they have not scrolled since: the
   * file they chose stays the one they are at, though the end of the scroll
   * kept it from the top, and the next change is counted from the last one
   * sent to, not from a scroll still on its way there.
   */
  let sent: { hunk: number; path: string } | null = null;

  /** The file under the pinned head: the last whose head is at the view's top or past it. */
  function standingAt(list: CodeView<undefined, undefined>): string | null {
    const { shown } = review;
    const top = list.getScrollTop() + 1;
    let low = 0;
    let high = shown.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const at = list.getTopForItem(shown[mid]?.path ?? "");
      if (at !== undefined && at <= top) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return shown[low]?.path ?? null;
  }

  let asked = 0;
  /** The file they stood at a frame ago. */
  let passing: string | null = null;
  /** Says where the diffs stand once they stand there two frames running: a hard scroll passes files faster than anyone reads their names, and the tree opens none of their folders. */
  function spy(): void {
    if (asked || sent) {
      return;
    }
    asked = requestAnimationFrame(() => {
      asked = 0;
      if (!view || sent) {
        return;
      }
      const now = standingAt(view);
      if (now === passing) {
        review.current = now;
      } else {
        passing = now;
        spy();
      }
    });
  }

  /** Gives the list its files as they stand now. */
  function give(
    list: CodeView<undefined, undefined>,
    next: CodeViewDiffItem[],
    was: readonly CodeViewDiffItem[]
  ): void {
    const { current } = review;
    const same =
      was.length === next.length &&
      was.every(({ id }, at) => id === next[at]?.id);
    if (same) {
      list.setItems(next);
      const at = next.find(({ id }) => id === current);
      const top = at && list.getTopForItem(at.id);
      // Folded while its head was pinned over it: the head stays where it
      // is, and what comes after it comes up to it.
      if (
        at?.collapsed &&
        !was.includes(at) &&
        top !== undefined &&
        top < list.getScrollTop()
      ) {
        list.scrollTo({ align: "start", id: at.id, type: "item" });
      }
      return;
    }
    // @pierre/diffs 1.7.3 keeps the files it has drawn by their old places
    // when some come or go above them (CodeView `reconcileItems`), and leaves
    // one that went standing in the list: it is emptied first, then taken
    // back to where it stood.
    const place = was.length > 0 ? list.captureScrollAnchor() : null;
    list.setItems([]);
    list.setItems(next);
    if (!place) {
      return;
    }
    const ids = new Set(next.map(({ id }) => id));
    if (place.type !== "position" && ids.has(place.id)) {
      list.scrollToAnchor(place);
      return;
    }
    // At the very top it stands at its first file, and where the file it
    // stood at went, at the next one still there.
    const stood = place.type === "position" ? current : place.id;
    const from = was.findIndex(({ id }) => id === stood);
    const there =
      was.slice(from).find(({ id }) => ids.has(id))?.id ?? next.at(-1)?.id;
    if (there !== undefined) {
      list.scrollTo({ align: "start", id: there, type: "item" });
    }
  }

  let scroller: HTMLElement | undefined;
  const stand: Attachment<HTMLElement> = (root) => {
    scroller = root;
    const list = library.houseReview(
      root,
      () => ({
        diffStyle: split ? "split" : "unified",
        hunkSeparators: "line-info-basic",
        itemMetrics: { diffHeaderHeight: height },
        layout: { gap: 0, paddingBottom: foot, paddingTop: 0 },
        loadDiffFiles: wholeOf,
        stickyHeaders: true,
      }),
      putHeads
    );
    untrack(() => list.setup(root));
    let given: CodeViewDiffItem[] = [];
    $effect(() => {
      const next = review.shown.map(itemOf);
      untrack(() => {
        give(list, next, given);
        given = next;
        spy();
      });
    });
    view = list;
    // The person's own hand on the scroll: from here it says where it stands.
    const freed = () => {
      sent = null;
    };
    const offs = [
      list.subscribeToScroll(spy),
      ...(["wheel", "touchmove"] as const).map((hand) =>
        on(root, hand, freed, { passive: true })
      ),
      on(root, "pointerdown", (event) => {
        // On the scroll's own bar, never on what stands in it.
        if (event.target === root) {
          freed();
        }
      }),
      on(root, "keydown", freed),
    ];
    return () => {
      for (const off of offs) {
        off();
      }
      cancelAnimationFrame(asked);
      asked = 0;
      view = undefined;
      list.cleanUp();
      items.clear();
      endHeads();
    };
  };

  /* --------------------------------------------------------- where it goes */

  /** A press is followed by eye; a key, pressed over and over, is there at once. */
  type By = "key" | "press";

  /** Takes the diffs to file `path`'s head, or to one of its changes under it. */
  function send(path: string, hunk: number, by: By): void {
    const list = view;
    const change = diffAt(path)?.hunks[hunk];
    if (!list) {
      return;
    }
    const behavior = by === "key" ? "instant" : "smooth-auto";
    sent = { hunk, path };
    review.current = path;
    if (hunk > 0 && change) {
      const added = change.additionCount > 0;
      list.scrollTo({
        align: "start",
        behavior,
        id: path,
        lineNumber: added ? change.additionStart : change.deletionStart,
        side: added ? "additions" : "deletions",
        type: "line",
      });
    } else {
      list.scrollTo({ align: "start", behavior, id: path, type: "item" });
    }
  }

  const diffAt = (path: string): FileDiffMetadata | undefined =>
    items.get(path)?.item.fileDiff;

  /** How many stops a file is to the one stepping by change: each change it shows, or its head while it is folded; none once it is viewed. */
  function stopsIn(file: FolderChangedFile): number {
    if (!review.isFolded(file)) {
      return Math.max(1, diffAt(file.path)?.hunks.length ?? 1);
    }
    return review.isViewed(file) ? 0 : 1;
  }

  /** The change the view's top stands in, and whether it stands past that change's first line. */
  function changeAt(list: CodeView<undefined, undefined>): {
    hunk: number;
    past: boolean;
  } {
    const place = list.captureScrollAnchor();
    if (place.type !== "line" || place.id !== review.current) {
      return { hunk: 0, past: false };
    }
    const { lineNumber, side } = place;
    const hunks = diffAt(place.id)?.hunks ?? [];
    const starts = hunks.map(({ additionStart, deletionStart }) =>
      side === "deletions" ? deletionStart : additionStart
    );
    const hunk = Math.max(
      0,
      starts.findLastIndex((start) => start <= lineNumber)
    );
    return { hunk, past: lineNumber > (starts[hunk] ?? 0) };
  }

  /** The keyboard's from here: the keys step through the diffs. */
  export function focus(): void {
    scroller?.focus({ preventScroll: true });
  }

  /** Takes the diffs to file `path`'s head. */
  export function goTo(path: string): void {
    send(path, 0, "key");
  }

  /** Takes the diffs on to the next change or file, or back to the one before. */
  export function step(to: "change" | "file", by: 1 | -1, how: By): void {
    const list = view;
    const { shown } = review;
    const at = shown.findIndex(({ path }) => path === review.current);
    const file = shown[at];
    if (!(list && file)) {
      return;
    }
    if (to === "file") {
      const next = shown[at + by];
      send((next ?? file).path, 0, how);
      return;
    }
    const here =
      sent?.path === file.path
        ? { hunk: sent.hunk, past: false }
        : changeAt(list);
    const next = here.hunk + (by === -1 && here.past ? 0 : by);
    if (next >= 0 && next < stopsIn(file)) {
      send(file.path, next, how);
      return;
    }
    let beside = at + by;
    while (shown[beside] && stopsIn(shown[beside]) === 0) {
      beside += by;
    }
    const other = shown[beside];
    if (other) {
      send(other.path, by === 1 ? 0 : stopsIn(other) - 1, how);
    }
  }
</script>

<div
  class="h-full min-h-0 overflow-y-auto fold-room-0 overscroll-contain border-ui outline-none @max-beside/changes:border-t"
  data-slot="changes-diffs"
  {@attach stand}
></div>
