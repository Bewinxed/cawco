<script lang="ts">
  import { harnessName } from "@cawco/core/harness/kinds";
  import { LET_GO } from "@cawco/core/let-go";
  /**
   * What Files holds for one session: a search over all of it, then its
   * artifacts and its attachments, both in sight the moment it opens, each
   * under its own head (its glyph, its name, its count) and each scrolling
   * on its own, so neither hides below the other (owner: "each section
   * should scroll within"); the two part on the house hairline, the `ui`
   * edge every divider round them draws, the Session tab's resize handles
   * included (owner, 2026-12-13: "why do we have two kinds of dividers?").
   * While a region holds more than it
   * shows, a sign on its head says how many more, and a press scrolls them
   * into view.
   *
   * On a phone (`tabbed`) one list stands at a time, the whole of Files'
   * height, under a switch naming both with their counts (owner, 2026-12-17:
   * "on mobile in library it should be tabs for artifacts and attachments
   * not both"). The switch heads the list in its head's place, and
   * Thumbnails | List stands beside the search. Both lists stay laid out in
   * one cell, so each keeps its own scroll.
   *
   * Both lists are the hub's (files.svelte.ts): until one answers it claims
   * nothing (no count, no "nothing" line); past `--duration-loop` its
   * skeleton stands at the real layout's size, and the read arrives over one
   * `--duration-base` cross-fade. A read refused says so in its region's place
   * (RowFault), with Try again and the hub's own words.
   *
   * The artifacts waiting on the person, the ones its needs-you mark is
   * raised for, come first (waiting-first.ts), so the dots stand in sight
   * as it opens; the rest after them, newest first.
   *
   * Each list is its files' thumbnails or one row each, as the person picks
   * in its head (owner: "i want to be able to toggle this to list or
   * thumbnails"; pin 43, 2026-12-17: "why is there no list option for
   * attachements?"): the house rail (motion/Rail), Thumbnails | List by
   * their icons, at the head's trailing edge, kept in this browser for each
   * (files.svelte.ts `filesLook`). Both lists are one region here
   * (`region`), their files one kit card (ui/file-card). An
   * attachment is a card in the artifacts' columns (AttachmentCards), Show in
   * conversation on its corner. The search is the
   * finder's own field (FindField): artifacts by the hub's search (their
   * names, and the words on their pages, by the find engine's matcher),
   * attachments by the same matcher here; a region nothing matches says so
   * in its own place.
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { filesWords } from "@cawco/core/words/files";
  import { waitWords } from "@cawco/core/words/waits";
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { Button } from "#lib/components/ui/button/index.js";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";
  import { Rail } from "#lib/components/ui/rail/index.js";
  import fileCardBones from "#lib/components/ui/skeleton/bones/files-artifact-card.bones.json";
  import artifactRowsBones from "#lib/components/ui/skeleton/bones/files-artifact-rows.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import { IconChevronDown, IconListRows, IconThumbnails } from "#lib/icons.js";
  import { crossIn, reveal, revealOut } from "#lib/platform/arrives.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { turnList } from "#lib/platform/motion/turn.js";
  import { searchArtifacts } from "../artifact-api";
  import FindField from "../find/FindField.svelte";
  import { excerptParts } from "../find/find-rows";
  import { lightbox } from "../lightbox/lightbox-state.svelte";
  import RowFault from "../RowFault.svelte";
  import { needsStore } from "../stores/needs.svelte";
  import { previewsStore } from "../stores/previews.svelte";
  import { sessionsStore } from "../stores/sessions.svelte";
  import ArtifactCards from "./ArtifactCards.svelte";
  import AttachmentCards from "./AttachmentCards.svelte";
  import { attachedFile } from "./attached-file";
  import {
    type ArtifactCard,
    type AttachmentRow,
    artifactsOf,
    attachmentsOf,
    type FilesLook,
    type FilesRegion,
    filesLook,
    filesShown,
    makerOf,
    readArtifacts,
    readAttachments,
    searchAttachments,
  } from "./files.svelte";
  import { drawMissingPages } from "./page-thumbs.svelte";
  import { waitingFirst } from "./waiting-first";

  let {
    instanceId,
    onpick,
    onshow,
    onask,
    onattach,
    pickRefused = null,
    tabbed = false,
  }: {
    /** The session whose files these are. */
    instanceId: string;
    /** An artifact chosen: it opens where the caller shows it. */
    onpick: (artifact: ArtifactSummary) => void;
    /** Show in conversation pressed: the transcript goes to the message. */
    onshow: (attachment: AttachmentRow) => void;
    /** The empty state's one action pressed: the ask is in the composer. */
    onask: () => void;
    /** Attach a file pressed: the composer's own attach picker opens. */
    onattach: () => void;
    /**
     * An artifact chosen here that the hub would not show: said over the
     * artifacts, in its words, with Try again, never a toast (DESIGN.md,
     * The Work Outlives Its Surface Rule).
     */
    pickRefused?: { reason: string; again: () => unknown } | null;
    /** One list at a time, chosen by a switch at Files' head: a phone's. */
    tabbed?: boolean;
  } = $props();

  /**
   * The Empty Starts Work Rule, a session's own case: "Ask" takes its
   * object by name (DESIGN.md, Voice), the session's own agent by its harness, as
   * a sentence names it (its descriptor's `words.name`: Claude Code,
   * OpenCode, pi).
   */
  const askLabel = $derived.by(() => {
    const harness = sessionsStore.session(instanceId)?.harness;
    const agent = harness ? harnessName(harness) : "the agent";
    return `Ask ${agent} for a page`;
  });

  /** The artifact on show in the session's panel: its card stands chosen. */
  const chosen = $derived.by(() => {
    const preview = previewsStore.previews[instanceId];
    return preview?.state === "open" ? preview.artifact.id : null;
  });

  const uid = $props.id();
  let words = $state("");

  // Read again each time Files opens: what the session made and was sent
  // since, and the pictures the pane kept.
  $effect(() => {
    const id = instanceId;
    untrack(() => {
      readArtifacts(id);
      readAttachments(id);
    });
  });
  const artifactsRead = $derived(artifactsOf(instanceId));
  const attachmentsRead = $derived(attachmentsOf(instanceId));
  /** The session's artifacts in Needs you, which hold it on the person (core `heldOnPerson`). */
  const waiting = $derived(
    new Set(
      needsStore.artifactNeedsOpen
        .filter((need) => need.instanceId === instanceId)
        .map((need) => need.artifactId)
    )
  );
  /** Its artifacts as the hub lists them (newest first), the waiting ones first. */
  const artifacts = $derived(
    artifactsRead?.list ? waitingFirst(artifactsRead.list, waiting) : null
  );
  // The pages no pane has a picture of yet are drawn by the hub, one at a
  // time (page-thumbs); each card takes its picture as the list is read again.
  drawMissingPages(() => ({ artifacts, instanceId }));
  const attachments = $derived(attachmentsRead?.list ?? null);
  const artifactsFailed = $derived(
    artifacts === null ? (artifactsRead?.failed ?? null) : null
  );
  const attachmentsFailed = $derived(
    attachments === null ? (attachmentsRead?.failed ?? null) : null
  );
  const nothing = $derived(
    artifacts?.length === 0 && attachments?.length === 0
  );

  /**
   * The Claim Of Nothing Rule: inside `--duration-loop` a list still read
   * shows nothing of its own; past it, its skeleton stands, and what the
   * read brings (the list, or its "nothing" line) takes its place in one
   * reveal (motion/curves `reveal`, `revealOut`). Started again for each
   * session Files shows.
   */
  let waited = $state(false);
  $effect(() => {
    if (!instanceId) {
      return;
    }
    waited = false;
    const timer = setTimeout(() => {
      waited = true;
    }, dur("--duration-loop"));
    return () => clearTimeout(timer);
  });
  const artifactsGhost = $derived(
    waited && artifacts === null && !artifactsFailed
  );
  const attachmentsGhost = $derived(
    waited && attachments === null && !attachmentsFailed
  );
  /** How many skeleton cards stand for the masonry. */
  const GHOST_CARDS = 6;

  const asked = $derived(words.trim());

  /* ── The search ─────────────────────────────────────────────────── */
  /** The hub's hits for the words asked, in its order; null while none have come back. */
  let hits = $state<{
    q: string;
    ids: string[];
    within: Map<string, string>;
  } | null>(null);
  let searchFault = $state<string | null>(null);
  /** Try again on a refused search: the ask goes again, at once. */
  let searchTry = $state(0);
  /** The Try again last asked for, read as plain: only a new one skips the settle. */
  let triedAt = 0;
  /** Try again's own promise: settled once the hub answers the words again. */
  let retried: (() => void) | null = null;
  const searchAgain = () =>
    new Promise<void>((settled) => {
      retried = settled;
      searchTry += 1;
    });
  /** As the words settle, the hub is asked; a later ask supersedes. */
  const SETTLE_MS = 120;
  $effect(() => {
    const q = asked;
    const id = instanceId;
    const again = searchTry !== triedAt;
    triedAt = searchTry;
    if (!q) {
      hits = null;
      searchFault = null;
      return;
    }
    const stop = new AbortController();
    const done = () => {
      retried?.();
      retried = null;
    };
    const timer = setTimeout(
      () => {
        searchArtifacts(id, q, stop.signal)
          .then((answer) => {
            hits = {
              q,
              ids: answer.map((hit) => hit.id),
              within: new Map(
                answer.flatMap((hit) =>
                  hit.excerpt ? [[hit.id, hit.excerpt] as const] : []
                )
              ),
            };
            searchFault = null;
            done();
          })
          .catch((error: unknown) => {
            if (!stop.signal.aborted) {
              searchFault = failureWords(error);
              done();
            }
          });
      },
      again ? 0 : SETTLE_MS
    );
    return () => {
      clearTimeout(timer);
      stop.abort(LET_GO);
    };
  });
  /**
   * What the cards show while a search stands: before the hub's first
   * answer to it, every artifact; after, its last answer and its "N of M",
   * standing until the next answer replaces them, so a keystroke never
   * flashes the whole grid back.
   */
  const shownHits = $derived(asked ? hits : null);
  /** The hub has not answered the words as they stand yet. */
  const searching = $derived(!!asked && hits?.q !== asked && !searchFault);
  const cards = $derived.by<ArtifactCard[]>(() => {
    if (!artifacts) {
      return [];
    }
    if (!shownHits) {
      return artifacts.map((artifact) => ({
        artifact,
        maker: makerOf(artifact, instanceId),
        within: null,
      }));
    }
    const byId = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
    return shownHits.ids.flatMap((id) => {
      const artifact = byId.get(id);
      const excerpt = shownHits.within.get(id);
      return artifact
        ? [
            {
              artifact,
              maker: makerOf(artifact, instanceId),
              within: excerpt ? excerptParts(excerpt) : null,
            },
          ]
        : [];
    });
  });
  const attachmentHits = $derived(
    attachments ? searchAttachments(attachments, words) : []
  );
  /** A count: the whole, or once a search is answered, how many of the whole match; a tab, half a phone wide, says how many match alone. */
  const countOf = (shown: number, all: number, searched: boolean) => {
    if (!searched) {
      return `${all}`;
    }
    return tabbed ? `${shown}` : `${shown} of ${all}`;
  };
  /** The Earned Count Rule: a head counts only above 0. */
  const artifactsCount = $derived(
    artifacts && artifacts.length > 0
      ? countOf(cards.length, artifacts.length, !!shownHits)
      : null
  );
  const attachmentsCount = $derived(
    attachments && attachments.length > 0
      ? countOf(attachmentHits.length, attachments.length, !!asked)
      : null
  );
  /** Each list's count, as its head or its tab says it. */
  const counts = $derived({
    artifacts: artifactsCount,
    attachments: attachmentsCount,
  });
  /** The list on show where one stands at a time. */
  const onShow = $derived(filesShown.of(instanceId));
  const REGIONS: FilesRegion[] = ["artifacts", "attachments"];
  /** A region's floor: its head and two rows, one, or its own words. */
  const floor = (rows: number) => {
    if (rows >= 2) {
      return "two";
    }
    return rows === 1 ? "one" : "own";
  };
  /** Each list's thumbnails, or one row each: the person's pick. */
  const look = $derived({
    artifacts: filesLook.of("artifacts"),
    attachments: filesLook.of("attachments"),
  });
  const LOOKS: { id: FilesLook; label: string }[] = [
    { id: "thumbnails", label: filesWords.thumbnails },
    { id: "list", label: filesWords.list },
  ];
  /** The two regions' grid, which moves as either is turned. */
  let regions = $state<HTMLElement>();
  /** Turns a list to its other view, each file carried to its place (motion/turn). */
  const turnTo = (id: FilesRegion, to: FilesLook) => {
    const change = () => filesLook.set(id, to);
    const scroller = document.getElementById(`${uid}-${id}-scroll`);
    const list = scroller?.querySelector<HTMLElement>("[data-files-cards]");
    if (regions && scroller && list) {
      turnList(regions, list, scroller, change);
    } else {
      change();
    }
  };
  /** A region's least height: its head and a card, or its rows; its own words with nothing to show. */
  const floorOf = (region: FilesRegion, items: number, ghost: boolean) => {
    if (look[region] === "list") {
      return floor(ghost ? 2 : items);
    }
    return items > 0 || ghost ? "cards" : "own";
  };
  const artifactsFloor = $derived(
    floorOf("artifacts", cards.length, artifactsGhost)
  );
  const attachmentsFloor = $derived(
    floorOf("attachments", attachmentHits.length, attachmentsGhost)
  );

  /* ── Each region's own scroll ───────────────────────────────────── */
  /**
   * How many of a region's items stand past its foot, by region, and
   * whether the last change was the person's own scroll (`scrolled`): that
   * count lands without a morph, as a figure the reader moves by hand. A
   * file added or taken away, or the region resized, morphs it.
   */
  const more = $state<Record<string, { past: number; scrolled: boolean }>>({});
  /** The count as last written: read by the measure, which tracks nothing. */
  const written = new Map<string, number>();
  const writeMore = (region: string, past: number, scrolled = false) => {
    if (written.get(region) !== past) {
      written.set(region, past);
      more[region] = { past, scrolled };
    }
  };
  /**
   * Where the items in a scroller rest: each one's bottom edge, in px from
   * the top of the scroller's content, its offset parents read once for
   * every item they hold. Layout offsets, which neither a scroll nor a
   * transform moves, so a card mid-slide (reflow's `transform` or
   * `translate`) counts where it lands, with no style read.
   */
  const restingBottoms = (scroller: HTMLElement) => {
    const outer = scroller.offsetParent;
    const tops = new Map<Element, number>();
    const topOf = (parent: Element | null): number => {
      if (parent === scroller) {
        return 0;
      }
      if (!(parent instanceof HTMLElement) || parent === outer) {
        return -scroller.offsetTop - scroller.clientTop;
      }
      let top = tops.get(parent);
      if (top === undefined) {
        top = topOf(parent.offsetParent) + parent.offsetTop + parent.clientTop;
        tops.set(parent, top);
      }
      return top;
    };
    return (item: HTMLElement): number =>
      topOf(item.offsetParent) + item.offsetTop + item.offsetHeight;
  };
  /**
   * A region's scroll, read as it scrolls, resizes and changes: how many of
   * its items stand past its foot (the "N more" sign). Read inside the size
   * observer's delivery (frameObserver `read`), on the layout the frame has
   * just done, and written in the next frame. Read in a frame's callbacks
   * and on every scroll event instead, each reading laid the whole page out
   * under what the frame had changed and restyled every card for its
   * `translate`: 630ms of the owner's trace of a minute in the side pane
   * (nightly 9611), 25 of its whole-page layouts.
   */
  const measured =
    (region: FilesRegion): Attachment<HTMLElement> =>
    (scroller) => {
      let past = 0;
      /** It scrolled since the last reading; and whether that reading came of a scroll. */
      let scrolling = false;
      let scrolled = false;
      const write = () => writeMore(region, past, scrolled);
      const seen = frameObserver(write, {
        // The first report is written in its own frame, so the first frame
        // painted has its sign.
        first: () => write,
        read: () => {
          scrolled = scrolling;
          scrolling = false;
          const foot = scroller.scrollTop + scroller.clientHeight + 1;
          const bottomOf = restingBottoms(scroller);
          past = 0;
          for (const item of scroller.querySelectorAll<HTMLElement>(
            '[data-slot="file-card"]'
          )) {
            if (bottomOf(item) > foot) {
              past += 1;
            }
          }
        },
      });
      // A resize, or a card coming or going that resizes the list's box.
      seen.observe(scroller);
      const stopChildren = seen.observeChildren(scroller);
      // Not while its tab is put away (SessionSide): read there, it would
      // lay out what the page skips. Its first report as the tab comes
      // back reads it.
      const again = () => {
        if (!(scroller.closest("[data-offscreen]") || seen.readInFrame())) {
          seen.readNext();
        }
      };
      const added = new MutationObserver(again);
      added.observe(scroller, { childList: true, subtree: true });
      const scroll = () => {
        scrolling = true;
        again();
      };
      scroller.addEventListener("scroll", scroll, { passive: true });
      return () => {
        added.disconnect();
        scroller.removeEventListener("scroll", scroll);
        stopChildren();
        seen.disconnect();
        writeMore(region, 0);
      };
    };
  /** The sign's press: the region scrolls on by most of its height. */
  const scrollOn = (region: string) => {
    const scroller = document.getElementById(`${uid}-${region}-scroll`);
    scroller?.scrollBy({
      top: scroller.clientHeight * 0.8,
      behavior: scrollMotion(motionOk.current),
    });
  };

  /** A picture opens in the lightbox at its own size, out of its row's thumbnail. */
  const openPicture = async (
    src: string,
    alt: string,
    element: HTMLElement | null
  ) => {
    const picture = new Image();
    picture.src = src;
    await picture.decode().catch(() => undefined);
    lightbox.open({
      kind: "image",
      index: 0,
      shots: [
        {
          src,
          alt,
          cropped: true,
          element: element ?? undefined,
          width: picture.naturalWidth,
          height: picture.naturalHeight,
        },
      ],
    });
  };

  const openAttachment = (row: AttachmentRow, from: HTMLElement) => {
    if (row.open.kind === "image") {
      openPicture(
        row.open.src,
        row.open.alt,
        from.querySelector<HTMLElement>("img")
      );
    } else if (row.open.kind === "text") {
      lightbox.open({
        kind: "text",
        name: row.name,
        content: row.open.content,
      });
    } else if (row.open.href) {
      lightbox.open({
        kind: "file",
        path: row.name,
        source: attachedFile(row.open.href, row.name),
      });
    }
  };
</script>

<!-- Files' column: the search, then the regions or the segmented list,
     filling what its pane gives it. Every head, card and line starts on the
     pane's one inset (`inset`, a page's), each scroller's inside its own box, and no
     layer pads twice (the owner's pins, 2026-12-13: "can't tell header
     from content", "terrible use of nested paddings"). -->
<div class="relative flex min-h-0 flex-1 flex-col">
  {#if nothing}
    <!-- What the skeleton stood in for, in its reveal (reveal). -->
    <div data-files-empty class="flex min-h-0 flex-1 flex-col" in:reveal>
      <EmptyState
        pad="pane"
        line="Pages, canvases, previews, and shared files appear here."
        scene="files"
        actionSize="sm"
        primary={{ label: askLabel, onclick: onask }}
        title="No files yet"
      />
    </div>
  {:else}
    <div class="flex min-h-0 flex-1 flex-col" out:revealOut>
      {#if tabbed}
        <div class="mb-items flex-none px-inset">
          <Tabs.Root
            onValueChange={(next) => {
              const region = REGIONS.find((one) => one === next);
              if (region) {
                filesShown.set(instanceId, region);
              }
            }}
            value={onShow}
          >
            <Tabs.List aria-label={filesWords.whichList} fill>
              {#each REGIONS as id (id)}
                <Tabs.Trigger id="{uid}-{id}" value={id}>
                  <span>{filesWords[id]}</span>
                  {#if counts[id]}
                    <span class="num" data-files-head-count>{counts[id]}</span>
                  {/if}
                </Tabs.Trigger>
              {/each}
            </Tabs.List>
          </Tabs.Root>
        </div>
      {/if}
      <!-- The finder's own field (FindField), as Jump's. -->
      <div
        class="mb-items flex flex-none items-center gap-items px-inset"
        data-files-search
      >
        <div class="min-w-0 flex-auto">
          <FindField
            aria-label="Search this session's files, by name or by what is in them"
            autocapitalize="off"
            autocomplete="off"
            enterkeyhint="search"
            onclear={() => {
              words = "";
            }}
            oninput={(event) => {
              words = event.currentTarget.value;
            }}
            placeholder="Search names and contents…"
            spellcheck="false"
            type="text"
            value={words}
          />
        </div>
        {#if tabbed && counts[onShow]}
          {@render lookSwitch(onShow)}
        {/if}
      </div>
      {#if tabbed}
        <div
          class="grid min-h-0 flex-1 grid-cols-1 grid-rows-1"
          bind:this={regions}
        >
          {@render tabPanel("artifacts", artifactsBody)}
          {@render tabPanel("attachments", attachmentsBody)}
        </div>
      {:else}
        <!-- The two regions share the panel's height. Each track starts at
             its floor (its head and a card, two rows, one, or its own words)
             and grows toward what it holds; the room left is shared out
             evenly between the tracks still growing (grid track sizing), so a
             short region keeps all of itself and a long one takes the rest,
             and two long ones split it. On a short window (a landscape
             phone's, a desk at 200% zoom) the floors are each region's head
             alone, so both heads stay in sight and the rows scroll under
             them. A card's height: a landscape thumbnail and its two lines. -->
        <div
          class="grid min-h-0 flex-1 grid-rows-(--region-rows) content-box-start short-window:artifacts-floor-cards:artifacts-min-(--spacing-control-sm) short-window:artifacts-floor-one:artifacts-min-(--spacing-control-sm) short-window:artifacts-floor-two:artifacts-min-(--spacing-control-sm) short-window:attachments-floor-cards:attachments-min-(--seam-head-floor) tall-window:artifacts-floor-cards:artifacts-min-(--cards-floor) tall-window:artifacts-floor-one:artifacts-min-(--row-floor) tall-window:artifacts-floor-two:artifacts-min-(--rows-floor) tall-window:attachments-floor-cards:attachments-min-(--seam-cards-floor) short-window:attachments-floor-one:attachments-min-(--seam-head-floor) short-window:attachments-floor-two:attachments-min-(--seam-head-floor) tall-window:attachments-floor-one:attachments-min-(--seam-row-floor) tall-window:attachments-floor-two:attachments-min-(--seam-rows-floor)"
          bind:this={regions}
          {...reflow()}
          data-artifacts-floor={artifactsFloor}
          data-attachments-floor={attachmentsFloor}
          style:--region-rows={"minmax(var(--artifacts-min, min-content), auto) minmax(var(--attachments-min, min-content), auto)"}
          style:--region-seam="var(--spacing-region-seam)"
          style:--seam-head-floor="var(--spacing-seam-head-floor)"
          style:--cards-floor={"var(--spacing-files-list-cards-floor)"}
          style:--rows-floor={"var(--spacing-files-list-rows-floor)"}
          style:--row-floor={"var(--spacing-files-list-row-floor)"}
          style:--seam-cards-floor="var(--spacing-seam-cards-floor)"
          style:--seam-row-floor="var(--spacing-seam-row-floor)"
          style:--seam-rows-floor="var(--spacing-seam-rows-floor)"
        >
          {@render region("artifacts", artifactsBody)}
          {@render region("attachments", attachmentsBody)}
        </div>
      {/if}
    </div>
  {/if}
</div>

<!-- A list on a phone, its tab its name. The one not chosen is unseen and out
     of reach where it stands, keeping its scroll; the one chosen fades in. -->
{#snippet tabPanel(id: FilesRegion, body: Snippet)}
  <div
    aria-labelledby="{uid}-{id}"
    class={[
      "@container col-start-1 row-start-1 flex min-h-0 flex-col ground-here transition-opacity duration-(--duration-fast) ease-out",
      id !== onShow && "invisible opacity-0",
    ]}
    data-files-region={id}
    role="tabpanel"
  >
    {@render body()}
  </div>
{/snippet}

<!-- One of the two lists: its head as Caw's panel heads its sections (its
     name in the label role and strong ink, its count in meta after it), what
     is past its foot and Thumbnails | List at the head's end, outside the
     heading, so the heading's name is its own words; then its own scroll.
     The second parts from the first on the house hairline, 1px of the `ui`
     edge, as the resize handles draw it. -->
{#snippet region(id: FilesRegion, body: Snippet)}
  {const count = $derived(counts[id])}
  <section
    aria-labelledby="{uid}-{id}"
    class="@container flex min-h-0 flex-col ground-here"
    data-files-region={id}
    data-flip="box"
    data-turn-box
  >
    {#if id === "attachments"}
      <div
        class="mx-inset my-items flex-none border-t border-ui"
        data-files-rule
        data-turn-box
      ></div>
    {/if}
    <div
      class="flex min-h-control-sm flex-none items-center gap-items px-inset"
      data-files-head
      data-turn-box
    >
      <h3
        class="type-label flex min-w-0 flex-auto items-baseline gap-inside text-tx"
        id="{uid}-{id}"
      >
        <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
          >{filesWords[id]}</span
        >
        {#if count}
          <span
            class="num type-meta flex-none whitespace-nowrap text-tx-2"
            data-files-head-count>{count}</span
          >
        {/if}
      </h3>
      {@render moreSign(id)}
      {#if count}
        {@render lookSwitch(id)}
      {/if}
    </div>
    {@render body()}
  </section>
{/snippet}

<!-- Thumbnails | List: the house rail (motion/Rail, the new-session
     dialog's harness switch) across, each way its icon, its name the
     travelling label and the radio's accessible name. Earned: shown once
     the list has a file to show either way. -->
{#snippet lookSwitch(id: FilesRegion)}
  <Rail
    axis="x"
    look="well"
    items={LOOKS}
    label={filesWords.showAs[id]}
    onpick={(way) => {
      const picked = LOOKS.find((one) => one.id === way);
      if (picked && picked.id !== look[id]) {
        turnTo(id, picked.id);
      }
    }}
    value={look[id]}
  >
    {#snippet item(way)}
      {#if way.id === "list"}
        <IconListRows aria-hidden="true" class="size-icon-16" />
      {:else}
        <IconThumbnails aria-hidden="true" class="size-icon-16" />
      {/if}
    {/snippet}
  </Rail>
{/snippet}

<!-- What stands past a region's foot, on its head, so nothing the region
     holds ever stands under it (the owner's pin, 2026-12-13). -->
{#snippet moreSign(region: string)}
  {const sign = $derived(more[region])}
  {#if sign && sign.past > 0}
    <Button
      aria-controls="{uid}-{region}-scroll"
      class="flex-none"
      data-files-more={sign.past}
      icon={IconChevronDown}
      label="{sign.past} more"
      labelStill={sign.scrolled}
      onclick={() => scrollOn(region)}
      size="xs"
      variant="neutral"
    />
  {/if}
{/snippet}

{#snippet artifactsBody()}
  <RowFault
    class="mx-inset"
    again={pickRefused?.again}
    data-files-pick-refused
    reason={pickRefused?.reason}
  />
  {#if artifactsFailed}
    <RowFault
      reads
      class="mx-inset"
      again={() => readArtifacts(instanceId)}
      data-files-failed
      details={artifactsFailed}
      reason={filesWords.cantReadArtifacts}
    />
  {:else if asked && searchFault}
    <RowFault
      reads
      class="mx-inset"
      again={searchAgain}
      data-files-search-failed
      details={searchFault}
      reason="Couldn't search this session's artifacts"
    />
  {:else}
    <!-- The region's one place: its skeleton, then what the read brought,
         the skeleton handing its place to the read in its reveal (reveal,
         revealOut), and one read to the next in a cross-fade (crossIn). It
         holds its skeleton, its read, and the "N more" sign stands on its head;
         `relative` pins the view leaving (revealOut). -->
    <div class="relative flex min-h-0 flex-auto flex-col">
      {#if artifacts?.length === 0}
        <!-- A region with nothing made offers to ask for it, on the same
             line, wrapping under the words when the line is short. -->
        <div
          class="type-meta mx-inset flex min-h-control-sm flex-wrap items-center justify-between gap-x-items gap-y-inside wrap-anywhere text-tx-2"
          in:reveal
        >
          <span>Nothing made yet</span>
          <Button
            data-files-ask
            label={askLabel}
            onclick={onask}
            size="xs"
            variant="ghost"
          />
        </div>
      {:else if artifacts && shownHits && cards.length === 0}
        <p
          class="type-meta mx-inset flex min-h-control-sm items-center wrap-anywhere text-tx-2"
          data-files-none
          in:crossIn
        >
          {filesWords.noArtifactsMatch(shownHits.q)}
        </p>
      {:else if artifacts === null && artifactsGhost && look.artifacts === "thumbnails"}
        <div
          aria-busy="true"
          aria-label="Reading artifacts"
          class="min-h-0 flex-auto overflow-hidden fold-room-0 px-inset pt-items"
          data-files-wait="artifacts"
          role="status"
          out:revealOut
        >
          <ArtifactCards cards={[]} ghosts={GHOST_CARDS} {onpick} />
        </div>
      {:else if artifacts || artifactsGhost}
        <!-- Each region's own scroll, with the house fade at its foot while
             more is below, at its full length on every width as Caw's panel
             has it. It runs to the pane's edges, its scrollbar on the edge,
             and insets what it holds, so a row's pill, a card's edge, shadow
             and selection ring and the 44px touch areas stand in its own
             box; the list in it is as wide as its head (`w-region`),
             whatever room a scrollbar takes. The list's rows wait as their
             skeleton past the wait's grace (SkeletonOf hands over in place). -->
        <div
          aria-busy={searching || undefined}
          class={[
            "kit-edge-fade-block fade-len-row min-h-0 flex-auto overflow-x-hidden overflow-y-auto ps-inset pt-items",
            // Alone, it runs to the screen's foot.
            tabbed ? "fold-room-safe-foot" : "fold-room-inset",
          ]}
          data-files-scroll
          data-files-wait={artifacts ? undefined : "artifacts"}
          id="{uid}-artifacts-scroll"
          in:reveal
          {@attach !tabbed && measured("artifacts")}
        >
          <div class="w-region">
            <SkeletonOf
              label={waitWords.artifacts}
              bones={artifactRowsBones}
              loading={artifacts === null}
              place="files:artifact-rows"
              typical={{ count: 2 }}
            >
              <ArtifactCards {cards} {chosen} {onpick} view={look.artifacts} />
            </SkeletonOf>
          </div>
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet attachmentsBody()}
  {#if attachmentsFailed}
    <RowFault
      reads
      class="mx-inset"
      again={() => readAttachments(instanceId)}
      data-files-failed
      details={attachmentsFailed}
      reason={filesWords.cantReadAttachments}
    />
  {:else}
    <div class="relative flex min-h-0 flex-auto flex-col">
      {#if attachments?.length === 0}
        <!-- The Empty Starts Work Rule's by-hand way: a person sends
             attachments, so the composer's own Attach is offered. -->
        <div
          class="type-meta mx-inset flex min-h-control-sm flex-wrap items-center justify-between gap-x-items gap-y-inside wrap-anywhere text-tx-2"
          in:reveal
        >
          <span>Nothing attached yet</span>
          <Button
            data-files-attach
            label="Attach a file"
            onclick={onattach}
            size="xs"
            variant="ghost"
          />
        </div>
      {:else if attachments && attachmentHits.length === 0}
        <p
          class="type-meta mx-inset flex min-h-control-sm items-center wrap-anywhere text-tx-2"
          data-files-none
          in:crossIn
        >
          {filesWords.noAttachmentsMatch(asked)}
        </p>
      {:else if attachments || attachmentsGhost}
        <!-- The cards' own scroll: their skeleton past the wait's grace, the
             cards as they land (SkeletonOf hands over in place). -->
        <div
          class={[
            "kit-edge-fade-block fade-len-row min-h-0 flex-auto overflow-x-hidden overflow-y-auto ps-inset pt-items",
            // Alone, it runs to the screen's foot.
            tabbed ? "fold-room-safe-foot" : "fold-room-inset",
          ]}
          data-files-scroll
          data-files-wait={attachments ? undefined : "attachments"}
          id="{uid}-attachments-scroll"
          in:reveal
          style:--card-min="var(--spacing-artifact-card-min)"
          {@attach !tabbed && measured("attachments")}
        >
          <!-- It waits as the artifacts do: one file card's bones, a copy a
               column in the cards' own grid, or the rows'. -->
          <div class="w-region">
            <SkeletonOf
              label={waitWords.attachments}
              bones={look.attachments === "list"
                ? artifactRowsBones
                : fileCardBones}
              grid={look.attachments === "list"
                ? undefined
                : "grid grid-cols-fill-card-min items-start gap-items"}
              loading={attachments === null}
              place="files:attachments-{look.attachments}"
              typical={{ count: 2 }}
            >
              <AttachmentCards
                files={attachmentHits}
                onopen={openAttachment}
                {onshow}
                view={look.attachments}
              />
            </SkeletonOf>
          </div>
        </div>
      {/if}
    </div>
  {/if}
{/snippet}
