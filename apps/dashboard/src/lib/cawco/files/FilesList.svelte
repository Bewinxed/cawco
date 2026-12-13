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
   * The artifacts are a masonry of their thumbnails (ArtifactCards), or one
   * row each, as the person picks in the
   * Artifacts head (owner: "i want to be able to toggle this to list or
   * thumbnails"): the house rail (motion/Rail), Thumbnails | List by their
   * icons, at the head's trailing edge, kept in this browser
   * (files.svelte.ts `artifactsView`), so the bar's card, the drawer and the
   * float all open on it. On the drawer, whose segments are the heads, it
   * stands over the artifacts at the same trailing edge. An
   * attachment is a card in the artifacts' lanes (AttachmentCards): its
   * preview over its glyph, its name and "kind · who · age", Show in
   * conversation on the preview's corner. The search is the
   * finder's own field (FindField): artifacts by the hub's search (their
   * names, and the words on their pages, by the find engine's matcher),
   * attachments by the same matcher here; a region nothing matches says so
   * in its own place.
   *
   * On a phone (`segmented`) there is no room for two scrolls one over the
   * other: one list at a time under the kit's segmented control, Artifacts
   * | Attachments, each segment with its count (while searching, its hits),
   * the chosen list filling the rest of the drawer (owner: "aren't tabs for
   * attachments and artifacts a better fit here?").
   */
  import type { ArtifactSummary } from "@cawco/core/protocol";
  import { filesWords } from "@cawco/core/words/files";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { Button } from "#lib/components/ui/button/index.js";
  import EmptyState from "#lib/components/ui/empty/empty-state.svelte";
  import {
    TabItem,
    TabPanel,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { Rail } from "#lib/components/ui/rail/index.js";
  import artifactRowsBones from "#lib/components/ui/skeleton/bones/files-artifact-rows.bones.json";
  import attachmentCardsBones from "#lib/components/ui/skeleton/bones/files-attachment-cards.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import {
    IconChevronDown,
    IconLayers,
    IconListRows,
    IconPaperclip,
    IconThumbnails,
  } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import {
    crossIn,
    dur,
    motionOk,
    reveal,
    revealOut,
  } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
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
  import {
    type ArtifactCard,
    type ArtifactsView,
    type AttachmentRow,
    artifactsOf,
    artifactsView,
    attachmentsOf,
    readArtifacts,
    readAttachments,
    searchAttachments,
  } from "./files.svelte";
  import { drawMissingPages } from "./page-thumbs";
  import { waitingFirst } from "./waiting-first";

  let {
    instanceId,
    segmented = false,
    onpick,
    onshow,
    onask,
    onattach,
    pickRefused = null,
    onwant,
  }: {
    /** The session whose files these are. */
    instanceId: string;
    /** One list at a time under a segmented control: the phone's drawer. */
    segmented?: boolean;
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
    /**
     * The height Files would stand at with both regions whole, in px, as
     * it changes: what it stands at now, each region's scroll taking the
     * height of what it holds (a pane that gives Files its content's height
     * first, the Session tab's).
     */
    onwant?: (px: number) => void;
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

  /** The artifact on show in the session's panel: its card wears the selection pill. */
  const chosen = $derived.by(() => {
    const preview = previewsStore.previews[instanceId];
    return preview?.state === "open" ? preview.artifact.id : null;
  });

  const uid = $props.id();
  let words = $state("");
  /** The list the segmented control shows. */
  let list = $state("artifacts");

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
  // time (page-thumbs); their cards take the pictures as the list is read again.
  $effect(() => {
    const read = artifacts;
    const id = instanceId;
    if (read) {
      untrack(() => drawMissingPages(id, read));
    }
  });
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
        searchArtifacts(id, q, stop.signal).then(
          (answer) => {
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
          },
          (error: unknown) => {
            if (!stop.signal.aborted) {
              searchFault = failureWords(error);
              done();
            }
          }
        );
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
      return artifacts.map((artifact) => ({ artifact, within: null }));
    }
    const byId = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
    return shownHits.ids.flatMap((id) => {
      const artifact = byId.get(id);
      const excerpt = shownHits.within.get(id);
      return artifact
        ? [{ artifact, within: excerpt ? excerptParts(excerpt) : null }]
        : [];
    });
  });
  const attachmentHits = $derived(
    attachments ? searchAttachments(attachments, words) : []
  );
  /** A count: the whole, or once a search is answered, how many of the whole match. */
  const countOf = (shown: number, all: number, searched: boolean) =>
    searched ? `${shown} of ${all}` : `${all}`;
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
  /** A region's floor: its head and two rows, one, or its own words. */
  const floor = (rows: number) => {
    if (rows >= 2) {
      return "two";
    }
    return rows === 1 ? "one" : "own";
  };
  /** Thumbnails, or one row each: the person's pick, the same in every Files. */
  const view = $derived(artifactsView.shown);
  const VIEWS: { id: ArtifactsView; label: string }[] = [
    { id: "thumbnails", label: filesWords.thumbnails },
    { id: "list", label: filesWords.list },
  ];
  /** The masonry's floor is its head and a card; the list's, its rows' as the attachments' are. */
  const artifactsFloor = $derived.by(() => {
    if (view === "list") {
      return floor(artifactsGhost ? 2 : cards.length);
    }
    return cards.length > 0 || artifactsGhost ? "cards" : "own";
  });
  /** The attachments' floor is their head and a card, over the seam. */
  const attachmentsFloor = $derived(
    attachmentHits.length > 0 || attachmentsGhost ? "cards" : "own"
  );

  /* ── Each region's own scroll ───────────────────────────────────── */
  /** How many of a region's items stand past its foot, by region. */
  const more = $state<Record<string, number>>({});
  /** The same, as last written: read by the measure, which tracks nothing. */
  const written = new Map<string, number>();
  const writeMore = (region: string, past: number) => {
    if (written.get(region) !== past) {
      written.set(region, past);
      more[region] = past;
    }
  };
  /** Files' column, whose whole height `onwant` reads. */
  let column = $state<HTMLElement>();
  /** The height of what a region's scroll holds, its padding at its foot included. */
  const heldOf = (scroller: HTMLElement): number => {
    const top = scroller.getBoundingClientRect().top - scroller.scrollTop;
    let bottom = 0;
    for (const child of scroller.children) {
      bottom = Math.max(bottom, child.getBoundingClientRect().bottom - top);
    }
    return bottom + Number.parseFloat(getComputedStyle(scroller).paddingBottom);
  };
  /** What Files would stand at whole: its height now, each region's scroll at what it holds. */
  const reportWant = () => {
    if (!(onwant && column)) {
      return;
    }
    let px = column.offsetHeight;
    for (const scroller of column.querySelectorAll<HTMLElement>(
      "[data-files-scroll]"
    )) {
      px += heldOf(scroller) - scroller.clientHeight;
    }
    onwant(Math.ceil(px));
  };
  /** A region's scroll, measured as it scrolls and resizes: how many of its items stand past its foot (the "N more" sign). */
  const measured =
    (region: string, items: string): Attachment<HTMLElement> =>
    (scroller) => {
      const measure = () => {
        const foot = scroller.getBoundingClientRect().bottom;
        let past = 0;
        for (const item of scroller.querySelectorAll(items)) {
          // Where it stands once a slide in flight lands (reflow's
          // `translate`): the sign counts the list as it will rest.
          const [, y = "0"] = getComputedStyle(item).translate.split(" ");
          const sliding = Number.parseFloat(y) || 0;
          if (item.getBoundingClientRect().bottom - sliding > foot + 1) {
            past += 1;
          }
        }
        writeMore(region, past);
        reportWant();
      };
      // Measured now, so the first frame painted has its sign; a resize or
      // a list that changed in the next frame's callbacks (frameObserver):
      // the sign coming or going resizes the region and Files' card above
      // it, which a delivery, and the mutations a write inside one makes,
      // had already passed.
      measure();
      const seen = frameObserver(measure);
      seen.observe(scroller);
      seen.observeChildren(scroller);
      let frame = 0;
      const added = new MutationObserver(() => {
        if (frame === 0) {
          frame = requestAnimationFrame(() => {
            frame = 0;
            measure();
          });
        }
      });
      added.observe(scroller, { childList: true, subtree: true });
      scroller.addEventListener("scroll", measure, { passive: true });
      return () => {
        cancelAnimationFrame(frame);
        seen.disconnect();
        added.disconnect();
        scroller.removeEventListener("scroll", measure);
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
    }
  };
</script>

<!-- The calcs every row and head reads. A row's inset from the lead column's
     centre: its glyph's box, the lead's margin inside it; and the room a row
     keeps at its end for Show in conversation (the kit's xs button and the
     gap). Files' column: the search, then the regions or the segmented list,
     filling what its card or its drawer gives it. -->
<div
  bind:this={column}
  class="relative flex min-h-0 flex-1 flex-col"
  style:--lead-pad="var(--lead-glyph-pad)"
  style:--row-end="var(--spacing-files-list-row-end)"
>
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
      <!-- The finder's own field (FindField), as Jump's. -->
      <div class="mb-space-1 flex-none" data-files-search>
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
      {#if segmented}
        <!-- One list at a time under the kit's segmented control (Apple HIG,
           Segmented controls: "switch between closely related subviews"),
           each segment its noun and its count, equal widths. The phone's one
           list: the chosen list fills what is left of the drawer with its own
           scroll. -->
        <Tabs
          class="flex-1"
          layout="column"
          onValueChange={(next) => {
            list = next;
          }}
          value={list}
          values={["artifacts", "attachments"]}
        >
          <TabsList
            aria-label="Artifacts or attachments"
            class="mt-space-1"
            fill
          >
            <TabItem
              data-files-segment="artifacts"
              label="Artifacts"
              value="artifacts"
            >
              {#snippet after()}
                {#if artifactsCount}
                  <span class="num text-tx-2" data-files-head-count
                    >{artifactsCount}</span
                  >
                {/if}
              {/snippet}
            </TabItem>
            <TabItem
              data-files-segment="attachments"
              label="Attachments"
              value="attachments"
            >
              {#snippet after()}
                {#if attachmentsCount}
                  <span class="num text-tx-2" data-files-head-count
                    >{attachmentsCount}</span
                  >
                {/if}
              {/snippet}
            </TabItem>
          </TabsList>
          <!-- A region's only overflow is its scroller (The 44 Touch Rule:
               nothing around it clips its scrollbar or its rows' touch
               areas). -->
          <TabPanel
            data-files-region="artifacts"
            layout="column"
            value="artifacts"
          >
            {#if artifacts && artifacts.length > 0}
              <!-- The segment is the region's head: its switch stands over
                   the list at the same trailing edge. -->
              <div
                class="flex min-h-control-sm flex-none items-center justify-end gap-space-3 pe-space-3"
                data-files-head
              >
                {@render moreSign("artifacts")}
                {@render viewSwitch()}
              </div>
            {/if}
            {@render artifactsBody()}
          </TabPanel>
          <TabPanel
            data-files-region="attachments"
            layout="column"
            value="attachments"
          >
            {#if (more.attachments ?? 0) > 0}
              <div
                class="flex min-h-control-sm flex-none items-center justify-end pe-space-3"
                data-files-head
              >
                {@render moreSign("attachments")}
              </div>
            {/if}
            {@render attachmentsBody()}
          </TabPanel>
        </Tabs>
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
          class="grid min-h-0 flex-1 grid-rows-(--region-rows) content-box-start short-window:artifacts-floor-cards:artifacts-min-(--spacing-control-sm) short-window:artifacts-floor-one:artifacts-min-(--spacing-control-sm) short-window:artifacts-floor-two:artifacts-min-(--spacing-control-sm) short-window:attachments-floor-cards:attachments-min-(--seam-head-floor) tall-window:artifacts-floor-cards:artifacts-min-(--cards-floor) tall-window:artifacts-floor-one:artifacts-min-(--row-floor) tall-window:artifacts-floor-two:artifacts-min-(--rows-floor) tall-window:attachments-floor-cards:attachments-min-(--seam-cards-floor)"
          data-artifacts-floor={artifactsFloor}
          data-attachments-floor={attachmentsFloor}
          style:--region-rows={"minmax(var(--artifacts-min, min-content), auto) minmax(var(--attachments-min, min-content), auto)"}
          style:--region-seam="var(--spacing-region-seam)"
          style:--seam-head-floor="var(--spacing-seam-head-floor)"
          style:--cards-floor={"var(--spacing-files-list-cards-floor)"}
          style:--rows-floor={"var(--spacing-files-list-rows-floor)"}
          style:--row-floor={"var(--spacing-files-list-row-floor)"}
          style:--seam-cards-floor="var(--spacing-seam-cards-floor)"
        >
          <section
            aria-labelledby="{uid}-artifacts"
            class="flex min-h-0 flex-col"
            data-files-region="artifacts"
          >
            <!-- A section's head as Caw's panel heads its sections: its 16px
                 Solar duotone glyph in the rows' lead column, its name in the
                 label role and strong ink, its count in meta at the end, over
                 its region's scroll; the artifacts' Thumbnails | List after
                 the count, outside the heading, so the heading's name is its
                 own words. -->
            <div
              class="flex min-h-control-sm flex-none items-center gap-space-3 ps-lead-pad pe-space-3"
              data-files-head
            >
              <h3
                class="type-label mark-line flex min-w-0 flex-auto items-center gap-space-3 text-tx"
                id="{uid}-artifacts"
              >
                <span
                  class="grid w-row-compact flex-none place-items-center text-tx-2"
                  data-box
                  ><IconLayers aria-hidden="true" class="size-icon-16" /></span
                >
                <span
                  class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
                  >Artifacts</span
                >
                {#if artifactsCount}
                  <span
                    class="num type-meta ms-auto flex-none whitespace-nowrap text-tx-2"
                    data-files-head-count>{artifactsCount}</span
                  >
                {/if}
              </h3>
              {@render moreSign("artifacts")}
              {@render viewSwitch()}
            </div>
            {@render artifactsBody()}
          </section>
          <!-- The regions part on the house hairline: 1px of the `ui`
               edge, the ink and weight of the resize handles between the
               Session tab's views at rest. -->
          <section
            aria-labelledby="{uid}-attachments"
            class="mt-space-2 flex min-h-0 flex-col border-t border-ui pt-space-2"
            data-files-region="attachments"
            data-files-rule
          >
            <div
              class="flex min-h-control-sm flex-none items-center gap-space-3 ps-lead-pad pe-space-3"
              data-files-head
            >
              <h3
                class="type-label mark-line flex min-w-0 flex-auto items-center gap-space-3 text-tx"
                id="{uid}-attachments"
              >
                <span
                  class="grid w-row-compact flex-none place-items-center text-tx-2"
                  data-box
                  ><IconPaperclip
                    aria-hidden="true"
                    class="size-icon-16"
                  /></span
                >
                <span
                  class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
                  >Attachments</span
                >
                {#if attachmentsCount}
                  <span
                    class="num type-meta ms-auto flex-none whitespace-nowrap text-tx-2"
                    data-files-head-count>{attachmentsCount}</span
                  >
                {/if}
              </h3>
              {@render moreSign("attachments")}
            </div>
            {@render attachmentsBody()}
          </section>
        </div>
      {/if}
    </div>
  {/if}
</div>

<!-- Thumbnails | List: the house rail (motion/Rail, the new-session
     dialog's harness switch) across, each way its icon, its name the
     travelling label and the radio's accessible name. Earned: shown once
     the session has an artifact to show either way. -->
{#snippet viewSwitch()}
  {#if artifacts && artifacts.length > 0}
    <Rail
      axis="x"
      look="well"
      items={VIEWS}
      label={filesWords.artifactsView}
      onpick={(id) => {
        const picked = VIEWS.find((one) => one.id === id);
        if (picked) {
          artifactsView.set(picked.id);
        }
      }}
      value={view}
    >
      {#snippet item(way)}
        {#if way.id === "list"}
          <IconListRows aria-hidden="true" class="size-icon-16" />
        {:else}
          <IconThumbnails aria-hidden="true" class="size-icon-16" />
        {/if}
      {/snippet}
    </Rail>
  {/if}
{/snippet}

<!-- The sign at the region's trailing foot, over its fade, clear of the
     scrollbar. -->
{#snippet moreSign(region: string)}
  <!-- On the region's head, at its trailing edge, so nothing the region
       holds ever stands under it (the owner's pin, 2026-12-13). -->
  {#if (more[region] ?? 0) > 0}
    <Button
      aria-controls="{uid}-{region}-scroll"
      class="flex-none"
      data-files-more={more[region]}
      icon={IconChevronDown}
      label="{more[region]} more"
      onclick={() => scrollOn(region)}
      size="xs"
      variant="neutral"
    />
  {/if}
{/snippet}

{#snippet artifactsBody()}
  <RowFault
    again={pickRefused?.again}
    data-files-pick-refused
    reason={pickRefused?.reason}
  />
  {#if artifactsFailed}
    <RowFault
      again={() => readArtifacts(instanceId)}
      data-files-failed
      details={artifactsFailed}
      reason={filesWords.cantReadArtifacts}
    />
  {:else if asked && searchFault}
    <RowFault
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
          class="type-meta flex min-h-control-sm flex-wrap items-center justify-between gap-x-space-2 gap-y-space-1 px-space-3 wrap-anywhere text-tx-2"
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
          class="type-meta flex min-h-control-sm items-center px-space-3 wrap-anywhere text-tx-2"
          data-files-none
          in:crossIn
        >
          {filesWords.noArtifactsMatch(shownHits.q)}
        </p>
      {:else if artifacts === null && artifactsGhost && view === "thumbnails"}
        <div
          aria-busy="true"
          aria-label="Reading artifacts"
          class="min-h-0 flex-auto -me-space-2 overflow-hidden pe-space-2"
          data-files-wait="artifacts"
          role="status"
          out:revealOut
        >
          <ArtifactCards cards={[]} ghosts={GHOST_CARDS} {onpick} {view} />
        </div>
      {:else if artifacts || artifactsGhost}
        <!-- Each region's own scroll, with the house fade at its foot while
             more is below, at its full length on every width as Caw's panel
             has it. It pads its end into an equal negative margin (The 44
             Touch Rule), by Files' card's own inset (`--spacing-space-2`, FilesFace),
             so a row's Show in conversation keeps its touch area in the
             scroller's own box, the cards and rows still end on their head's
             trailing edge, and the scroller (and its scrollbar) ends on the
             card's edge, never past it. The list's rows wait as their
             skeleton past the wait's grace (SkeletonOf hands over in place). -->
        <div
          aria-busy={searching || undefined}
          class="kit-edge-fade-block fade-len-row min-h-0 flex-auto -me-space-2 overflow-y-auto overscroll-contain pe-space-2 scrollbar-thin scrollbar-thumb-ui-2 scrollbar-track-transparent"
          data-files-scroll
          data-files-wait={artifacts ? undefined : "artifacts"}
          id="{uid}-artifacts-scroll"
          in:reveal
          {@attach measured("artifacts", "[data-files-card]")}
        >
          <SkeletonOf
            label={waitWords.artifacts}
            bones={artifactRowsBones}
            loading={artifacts === null}
            place="files:artifact-rows"
            typical={{ count: 2 }}
          >
            <ArtifactCards {cards} {chosen} {onpick} {view} />
          </SkeletonOf>
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet attachmentsBody()}
  {#if attachmentsFailed}
    <RowFault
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
          class="type-meta flex min-h-control-sm flex-wrap items-center justify-between gap-x-space-2 gap-y-space-1 px-space-3 wrap-anywhere text-tx-2"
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
          class="type-meta flex min-h-control-sm items-center px-space-3 wrap-anywhere text-tx-2"
          data-files-none
          in:crossIn
        >
          {filesWords.noAttachmentsMatch(asked)}
        </p>
      {:else if attachments || attachmentsGhost}
        <!-- The cards' own scroll: their skeleton past the wait's grace, the
             cards as they land (SkeletonOf hands over in place). -->
        <div
          class="kit-edge-fade-block fade-len-row min-h-0 flex-auto -me-space-2 overflow-y-auto overscroll-contain pe-space-2 scrollbar-thin scrollbar-thumb-ui-2 scrollbar-track-transparent"
          data-files-scroll
          data-files-wait={attachments ? undefined : "attachments"}
          id="{uid}-attachments-scroll"
          in:reveal
          {@attach measured("attachments", "[data-files-row]")}
          {@attach highlight({ rows: "[data-files-row]", axis: "xy" })}
        >
          <SkeletonOf
            label={waitWords.attachments}
            bones={attachmentCardsBones}
            loading={attachments === null}
            place="files:attachment-cards"
            typical={{ count: 2 }}
          >
            <AttachmentCards
              files={attachmentHits}
              onopen={openAttachment}
              {onshow}
            />
          </SkeletonOf>
        </div>
      {/if}
    </div>
  {/if}
{/snippet}
