<script lang="ts">
  import type { Unplaced } from "@cawco/core/comments/made-view";
  import { type Pin, pinHeld, type Said } from "@cawco/core/comments/model";
  import { parse } from "@cawco/core/find-match";
  import type { HeldSends } from "@cawco/core/held-sends";
  import { pinName } from "@cawco/core/pin-name";
  import { artifactWords as words } from "@cawco/core/words/artifacts";
  /**
   * The Comments rail (the artifact panel's surface brief, The Comments
   * rail): on a desk a card hung from the head's glass, one shape with it
   * as Caw's card is with his (the owner's pin on the Working area: "connected
   * to the comments icon just like the top-right caw bar"), the head's
   * Comments its pressed toggle and its one way shut, the page narrowed to
   * meet it; on a phone the well's bottom sheet (PreviewPane, ThreadSheet's
   * drawer: a grabber, half its room and the whole room), shut by its
   * Close, a drag down or Comments, never by a press outside.
   *
   * Its bar is one row (The Title Bars Follow Liquid Glass Rule; HIG,
   * Toolbars, Item groupings): leading, on the phone's sheet only, Close in
   * its own glass (HIG, Sheets: a single-view sheet's Cancel leads), then
   * the lists as a glass switch, Open and Resolved, each with its count
   * after its name; no title, the card opened by its icon. While he holds
   * comments Send trails the bar and the rest of it folds into More, and
   * the lists, Held among them, stand under the bar at the rail's width.
   * Each list stands in the order its menu names and no other: Newest is by last activity alone, so what waits on him shows
   * by its row's dot where its time puts it (the owner, 2026-12-01: the
   * rail "shows Now at the end … seems ur not sorting by timestamp"), and
   * what changed since he looked is the page's to show, not the list's
   * (the owner's pick: "On the page only").
   * Trailing, one glass of bare symbols: Search, a comment on the whole
   * page and the order. Search (or `/`) turns
   * the bar into the search field and its Close (HIG, Search fields: in a
   * top toolbar search "appears as a toolbar button. When someone taps it,
   * it animates into a search field"): Find's engine, core find-match, over
   * each comment's number, words, place and state; Esc clears it, and Esc
   * on an empty field or its Close folds it back.
   * Then the rows, newest first
   * by last activity (or top of page first), each one press in up to four
   * lines (The Row Dress Rule): the same pill as on the page in its mark
   * cell; the place, its name in label at 500 in the row ink and its age at
   * the line's end in meta; the words in body, two lines at most; what it
   * carries as a strip of 20px thumbs, four at most, then "+N"; what came
   * back in meta, after its speaker's glyph (the agent's ghost in the line's
   * ink, the person's in the brand ink), in the strong ink while unread
   * (while the agent works on it, the pill's live dot says so and the line
   * keeps what was said last: The Row Dress Rule), "Not sent. Why." in the
   * fail ink when its delivery reached no one or it stands only on the page,
   * and nothing for a comment sent and unanswered (its filled pill says so).
   * A comment goes to the session by itself once written; one not sent has
   * Try again under its row's end, on a desk and under a finger alike. On
   * hover or focus the age gives way to Resolve; none under a finger.
   *
   * Until the pane holds the doc nothing is counted or claimed empty (The
   * Claim Of Nothing Rule): the rows' plain surface inside
   * `--duration-loop` (The Real Wait Rule), then the rows' captured
   * skeleton (SkeletonOf), which hands over to the first read in place; or the read's fault on its line
   * with Try again (RowFault). While a link of the comments' stands lost the
   * same fault line stands over the rows, which keep their last read.
   */
  import { commentWords as said } from "@cawco/core/words/comments";
  import { previewWords } from "@cawco/core/words/preview";
  import { waitWords } from "@cawco/core/words/waits";
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import AskHere from "#lib/cawco/AskHere.svelte";
  import { Asker, type AskHereRequest } from "#lib/cawco/ask-here.svelte.js";
  import RegionBoundary from "#lib/cawco/RegionBoundary.svelte";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import {
    BarGlass,
    BarItem,
    BarSegments,
  } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { goes, Unfold } from "#lib/components/ui/collapsible/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import commentRowsBones from "#lib/components/ui/skeleton/bones/files-comment-rows.bones.json";
  import commentRowsEmpty from "#lib/components/ui/skeleton/bones/files-comment-rows.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import {
    IconClose,
    IconMore,
    IconPlus,
    IconSearch,
    IconSort,
  } from "#lib/icons.js";
  import { crossIn, crossOut, turns } from "#lib/platform/arrives.js";
  import { frameObserver, frameSize } from "#lib/platform/frame-observer.js";
  import { dur, motionOk } from "../../platform/motion/curves.svelte";
  import { ListSwap } from "../../platform/motion/list-swap.svelte";
  import type { Reader } from "../reader-skills.svelte";
  import type { ComposerDraft } from "../transcript/composer-draft.svelte";
  import type { ListHold } from "./artifact-doc";
  import CommentComposer from "./CommentComposer.svelte";
  import {
    type RailList,
    type RailSort,
    saidDraft,
    searched,
    sortedPins,
  } from "./comment-rows";
  import PinRow, { type PinBack } from "./PinRow.svelte";

  const primary = claimPrimary();

  let {
    pins,
    hold,
    down,
    open: current,
    focused,
    live,
    unread,
    retrying = new Set(),
    layout = "beside",
    onopen,
    onhover,
    onretry,
    onclose,
    onpage,
    pageOpen = false,
    onpageclose,
    pageComposer,
    held = 0,
    note = null,
    noteTo = null,
    onnote,
    onsendheld,
    sendRefused = null,
    onsendrefusedclosed,
    onresolve,
    onretrypin,
    onshown,
    whyNotSent = () => null,
    heldFor = () => null,
    unsent = new Map(),
    ondeleteunsent = () => Promise.resolve(),
    awayOf = () => undefined,
    draft = null,
    onopendraft = () => undefined,
    filter = $bindable("open"),
    sort = $bindable("newest"),
    scroll = $bindable(0),
  }: {
    pins: Pin[];
    /** Whether the pins are read yet (artifact-doc.ts `ListHold`). */
    hold: ListHold;
    /** What closed the comments' link to the hub, word for word, while it stands lost; null while they reach it. */
    down: string | null;
    /** The comment whose thread is open: its row is pressed. */
    open: string | null;
    /** The comment J and K stand on. */
    focused: string | null;
    /** Comments the agent is working on now. */
    live: ReadonlySet<string>;
    /** Comments with an answer the person hasn't read. */
    unread: ReadonlySet<string>;
    /** The comments whose Try again is on its way. */
    retrying?: ReadonlySet<string>;
    /** Beside the page, or the well's foot sheet. */
    layout?: "beside" | "sheet";
    /** Opens a comment's thread; `via` says whether a key or a press opened it. */
    onopen: (id: string, via: "key" | "pointer") => void;
    /** The pointer or the keyboard rests on a comment's row (its element chosen on the page), or leaves it (null). */
    onhover: (id: string | null) => void;
    onretry: () => void;
    onclose: () => void;
    /** A comment on the whole page: its composer opens. */
    onpage: () => void;
    /**
     * Beside the page: the whole-page comment's composer stands, unfolded
     * under the rail's bar where its + is, as Send all's note does.
     */
    pageOpen?: boolean;
    /** That composer put away (Escape, its + pressed again). */
    onpageclose?: () => void;
    /** That composer, as the pane draws it. */
    pageComposer?: Snippet;
    /** The comments whose words the person holds to send together (core `pinHeld`). */
    held?: number;
    /** Send all's note as the person has it so far, kept by the pane; null until its drafts are here, and Send all with them. */
    note?: ComposerDraft | null;
    /** The session the note goes to, whose skills its `/` names. */
    noteTo?: Reader | null;
    /** The note's words or files moved: the pane keeps them. */
    onnote?: () => void;
    /** Send all: everything held goes with the note; the refusal's sentence when nothing went. */
    onsendheld?: (said: Said) => string | null;
    /** Send all the hub refused (core `lostWrites`): its note and the hub's reason, said in the note it was sent from, open again with its words. */
    sendRefused?: { note: Said; why: string } | null;
    /** The person put away a refused Send all's note (Cancel, Escape): the pane lets it go. */
    onsendrefusedclosed?: () => void;
    onresolve: (id: string, resolved: boolean) => void;
    /** A comment not sent, tried again: it goes to the session once more. */
    onretrypin: (id: string) => void;
    /** The rows as drawn, by pin id, in the tab in front and its order. */
    onshown?: (ids: string[]) => void;
    /** Why a comment hasn't reached the session, in words, when its delivery reached no one or it stands only on the page; null while it is on its way. */
    whyNotSent?: (pin: Pin) => string | null;
    /** What a comment held on its project waits for (core held-sends.ts); null when it is not. */
    heldFor?: (pin: Pin) => HeldSends | null;
    /** What waits unsent from before an update (pane-doc `unsent`), by its comment; those the hub has never had (`whole`) are only sent or deleted. */
    unsent?: ReadonlyMap<string, { whole: boolean }>;
    /** All of it deleted. */
    ondeleteunsent?: () => Promise<void>;
    /** Why the page doesn't draw a pin on its element in its own view (pane-doc `awayOf`); undefined where the doc's moved mark says it. */
    awayOf?: (id: string) => Unplaced | undefined;
    /** The half-written comment the page draws nowhere (pin-composer `strayDraft`): the Open list's first row. */
    draft?: Pin | null;
    /** That row pressed: its composer opens again. */
    onopendraft?: () => void;
    filter?: RailList;
    sort?: RailSort;
    scroll?: number;
  } = $props();

  let query = $state("");
  /** What the rows are searched for: the query once it has rested `--duration-fast`. */
  let asked = $state("");
  $effect(() => {
    const now = query;
    const wait = setTimeout(
      () => {
        asked = now;
      },
      now ? dur("--duration-fast") : 0
    );
    return () => clearTimeout(wait);
  });
  let searchField = $state<HTMLInputElement | null>(null);
  /** The bar is the search field: Search pressed, or `/`. */
  let searching = $state(false);
  /**
   * The search field opens from Search's place at the bar's trailing end,
   * across to its leading end, and the bar it replaces is wiped away by the
   * same edge: one clip on the drawer's curve over --duration-slow, the field's
   * from its leading side and the bar's from its trailing side, so at every
   * frame each stands where the other doesn't and nothing stands on
   * anything (as Safari's and Mail's search fields grow out of their
   * button). Closing runs it back. With reduced motion they cross-fade, as
   * every swap does.
   */
  const wiping = (from: "start" | "end") => ({
    cut: {
      away: `inset(0 ${from === "end" ? 100 : 0}% 0 ${from === "start" ? 100 : 0}% round var(--radius-pill))`,
      stands: "inset(0 0% 0 0% round var(--radius-pill))",
    },
    ease: "--ease-drawer" as const,
    fade: 1,
    over: "--duration-slow" as const,
  });
  /**
   * The field and the bar share the head's one cell (a one-cell grid), so
   * the row coming never takes room from the row leaving: lifted out of the
   * flow as its wipe began, the bar was measured after the field had joined
   * the row and held half its width, its Search, + and Sort jumping onto
   * the lists for the wipe's first frames. The leaving row only stands out
   * of the pointer's way.
   */
  const untouched = () => ({ "pointer-events": "none" });
  /** The field: drawn from the trailing end. */
  const fieldIn = (node: HTMLElement) =>
    motionOk.current ? turns(node, wiping("start")) : crossIn(node);
  const fieldOut = (node: HTMLElement) =>
    motionOk.current
      ? turns(node, { ...wiping("start"), lift: untouched })
      : crossOut(node);
  /** The bar: put away toward its leading end as the field comes. */
  const barIn = (node: HTMLElement) =>
    motionOk.current ? turns(node, wiping("end")) : crossIn(node);
  const barOut = (node: HTMLElement) =>
    motionOk.current
      ? turns(node, { ...wiping("end"), lift: untouched })
      : crossOut(node);
  /** The floating stack's height over the rows, px (its bar, the lists and what opens under them): the rows' top padding. */
  let headHeight = $state(0);
  /**
   * The rows fit their box: nothing in them to scroll. In the sheet a
   * finger's pan there is then no one's (`touch-action: none`): left to the
   * browser, a list too short to scroll handed it on past the sheet, to the
   * transcript behind the panel. A list that runs past its box scrolls
   * under the finger and holds its scroll (design.css `overflow-y-auto`).
   */
  let rowsFit = $state(true);
  /** The box the rows scroll in: a swap of lists starts the new one at its top (motion/list-swap). */
  let rowsBox: HTMLElement | null = null;
  const rowsRun: Attachment<HTMLElement> = (node) => {
    rowsBox = node;
    const read = () => {
      rowsFit = node.scrollHeight <= node.clientHeight;
    };
    const sized = frameObserver(read);
    sized.observe(node);
    const rows = new MutationObserver(() => sized.request());
    rows.observe(node, { characterData: true, childList: true, subtree: true });
    read();
    return () => {
      rowsBox = null;
      sized.disconnect();
      rows.disconnect();
    };
  };
  let searchButton = $state<HTMLElement | null>(null);
  /** `/` from the pane, or Search: the bar becomes the field, and it takes the keyboard. */
  export function focusSearch() {
    searching = true;
  }
  // The field takes the keyboard as it stands in the bar.
  $effect(() => {
    if (searching && searchField) {
      searchField.focus();
    }
  });
  /** The field folds back into its symbol, which takes the keyboard back. */
  function closeSearch() {
    query = "";
    searching = false;
    requestAnimationFrame(() => searchButton?.focus());
  }

  const openPins = $derived(pins.filter((pin) => !pin.resolvedAt));
  const resolvedPins = $derived(pins.filter((pin) => !!pin.resolvedAt));
  /** What he holds to send together (core `pinHeld`): its own list while it holds any. */
  const heldPins = $derived(pins.filter(pinHeld));
  /**
   * A search looks in every list, never the one in front alone, and its hits
   * stand under the name of the list each is in (Open, Resolved), so a hit
   * is never hidden behind a list he isn't on.
   */
  const searchedGroups = $derived(
    asked.trim()
      ? [
          {
            value: "open" as const,
            name: said.open,
            pins: searched(sortedPins(openPins, sort), asked),
          },
          {
            value: "resolved" as const,
            name: said.resolved,
            pins: searched(sortedPins(resolvedPins, sort), asked),
          },
        ].filter((group) => group.pins.length > 0)
      : null
  );
  const shown = $derived.by(() => {
    if (searchedGroups) {
      return searchedGroups.flatMap((group) => group.pins);
    }
    const inFront: Record<RailList, Pin[]> = {
      open: openPins,
      resolved: resolvedPins,
      held: heldPins,
    };
    return sortedPins(inFront[filter], sort);
  });
  /** The draft's row, in the Open list alone. */
  const drafted = $derived(filter === "open" ? draft : null);
  const failed = $derived(typeof hold === "object" ? hold.failed : null);
  /** Another list chosen: the lists swap as the app swaps a view (motion/list-swap). */
  const listSwap = new ListSwap<never>();
  /** A list's count once the pins are read, and only above 0 (The Earned Count Rule). */
  const counted = (count: number) =>
    hold === "ready" && count > 0 ? count : null;
  /**
   * The lists, each a segment under the bar with its count (HIG, Segmented
   * controls: "a segmented control can … switch between closely related
   * views"): Open, Resolved, and Held while he holds any; one stands
   * chosen.
   */
  const lists = $derived([
    {
      value: "open" as const,
      name: said.open,
      count: openPins.length + (draft ? 1 : 0),
    },
    {
      value: "resolved" as const,
      name: said.resolved,
      count: resolvedPins.length,
    },
    ...(heldPins.length > 0
      ? [{ value: "held" as const, name: said.held, count: heldPins.length }]
      : []),
  ]);
  // The list in front goes when it does (Held once all of it is sent):
  // Open stands in its place.
  $effect(() => {
    if (hold === "ready" && !lists.some((one) => one.value === filter)) {
      untrack(() => {
        filter = "open";
      });
    }
  });
  /** The query's words, for the matching words a row marks. */
  const marked = $derived(parse(asked).tokens);

  /*
   * The focused comment's own filter shows, so J and K never land on a
   * hidden row: as the focus moves to a comment (a key, a press on its pill
   * or its chip, an address). A comment resolved or reopened moves no
   * tab: the focus moves instead (below).
   */
  let toldFor: string | null = null;
  /** The rail as it mounts (a phone's sheet standing back after a thread): its tab is what it was. */
  let mounting = true;
  $effect(() => {
    const pin = pins.find((one) => one.id === focused);
    const state = pin ? pin.id : null;
    const first = mounting;
    mounting = false;
    if (!pin || state === toldFor) {
      return;
    }
    toldFor = state;
    untrack(() => {
      if (first) {
        return;
      }
      filter = pin.resolvedAt ? "resolved" : "open";
    });
  });

  /*
   * The rows as drawn, in the tab in front and its order, told to the pane
   * (`onshown`): a comment resolved or reopened there leaves the tab, and the
   * focus moves to the row after it in that order (PreviewPane `focusPast`),
   * never the tab. The tab they were drawn in is kept, so a row leaving
   * because its tab changed goes at once (`rowOut`).
   */
  let tabWas: typeof filter = untrack(() => filter);
  $effect(() => {
    const now = shown.map((pin) => pin.id);
    const front = filter;
    untrack(() => {
      tabWas = front;
      onshown?.(now);
    });
  });

  /**
   * A row leaving the tab in front of him folds shut as it fades (the kit's
   * fold). One that goes with its tab (another tab chosen) goes at once.
   */
  const rowOut = (node: HTMLElement) => goes(node, filter === tabWas);

  /** The rows come back where they were read: the rail shut and open again keeps its scroll. */
  const keepScroll = (read: HTMLElement) => {
    // The rows' box, which they now stand in through their skeleton
    // (SkeletonOf): its attachment ran as it mounted, before theirs.
    if (rowsBox?.contains(read)) {
      rowsBox.scrollTop = untrack(() => scroll);
    }
  };

  /** A pill's dot: the agent at work on it, else an answer unread, else none. */
  /**
   * What a row leads with: the agent working on it (live); an answer unread
   * or a change since he looked, which wait on him (unread, the needs-you
   * dot); held to send together (held); else nothing.
   */
  const needOf = (pin: Pin): "live" | "unread" | "held" | null => {
    if (live.has(pin.id)) {
      return "live";
    }
    if (unread.has(pin.id)) {
      return "unread";
    }
    return pinHeld(pin) || unsent.has(pin.id) ? "held" : null;
  };

  /** The list's one question: everything unsent deleted at once. */
  const asks = new Asker<AskHereRequest>();
  const askDeleteUnsent = () => {
    asks.ask({
      at: "unsent",
      title: said.deleteUnsentTitle(unsent.size),
      body: said.deleteUnsentBody,
      confirmLabel: said.deleteOne,
      destructive: true,
      pendingLabel: said.deleting,
      run: ondeleteunsent,
    });
  };

  /** Send all's note standing open under the bar, and why the last Send all didn't go. */
  let noting = $state(false);
  let noteRefused = $state<string | null>(null);
  // Nothing held, nothing to send: the note goes with the last of them.
  $effect(() => {
    if (held === 0) {
      noting = false;
    }
  });
  // A Send all the hub refused stands open again where it was pressed: its
  // note as written, or as the person has changed it since, and why it
  // didn't go.
  $effect(() => {
    const refused = sendRefused;
    const writing = note;
    if (refused && writing) {
      untrack(() => {
        if (!writing.hasContent) {
          writing.fill(saidDraft(refused.note));
        }
        noteRefused = refused.why;
        noting = true;
      });
    }
  });
  /** The person puts the note away: a refused Send all's with it. */
  function closeNote() {
    noting = false;
    noteRefused = null;
    if (sendRefused) {
      onsendrefusedclosed?.();
    }
  }
  /** Send all stands in the bar: Search, + and Sort fold into More. */
  const sending = $derived(held > 0 && note !== null);
  /** + opens the whole page's composer inside the rail (a desk's). */
  const besidePage = $derived(
    layout === "beside" && pageComposer !== undefined
  );
  /** +, or its row in More: the whole page's composer, opened or put away. */
  function wholePage() {
    if (besidePage && pageOpen) {
      onpageclose?.();
      return;
    }
    noting = false;
    onpage();
  }
  function sendHeldNow(writing: ComposerDraft, noted: Said) {
    const refused = onsendheld?.(noted) ?? null;
    noteRefused = refused;
    if (refused === null) {
      noting = false;
    } else if (writing.unsent) {
      writing.fill(writing.unsent);
      writing.settle();
    }
  }

  /** What a row says on its line 3, if anything. */
  const backOf = (pin: Pin): PinBack => {
    // Held to send with the others: marked Unsent (the owner's pick, "When
    // does the agent hear a comment?", 2026-10-26).
    if (pinHeld(pin) || unsent.has(pin.id)) {
      return { kind: "held" as const };
    }
    // Unsent, or a write of it the hub refused: the pane says when (`notSentWhy`).
    const why = whyNotSent(pin);
    if (why) {
      return {
        kind: "notSent" as const,
        why,
        again: heldFor(pin) === null,
      };
    }
    const last = pin.thread.length > 1 ? pin.thread.at(-1) : undefined;
    if (!last) {
      return null;
    }
    const text =
      last.text.split("\n")[0]?.trim() ||
      (last.attachments ?? []).map((one) => one.name).join(", ");
    return {
      kind: "said" as const,
      by: last.by === "agent" ? ("agent" as const) : ("you" as const),
      text,
      unread: last.by === "agent" && unread.has(pin.id),
    };
  };
</script>

<!-- One comment that throws as it is drawn fails as one line in its place;
     the comments round it stand (RegionBoundary). -->
{#snippet boundedRow(pin: Pin)}
  <RegionBoundary as="li" face="line" part="comment">
    <PinRow
      back={backOf(pin)}
      chosen={pin.id === current}
      focused={pin.id === focused}
      leave={rowOut}
      {marked}
      need={needOf(pin)}
      {onhover}
      {onopen}
      onresolve={unsent.get(pin.id)?.whole ? undefined : onresolve}
      onretry={onretrypin}
      {pin}
      retrying={retrying.has(pin.id)}
      title={pin.movedAt ? said.offPage(awayOf(pin.id)) : pinName(pin)}
    />
  </RegionBoundary>
{/snippet}

<!-- The orders the rows come in, as radio items: Sort's menu, or More's
     group under its heading while Send all stands. -->
{#snippet orders(headed: boolean)}
  <DropdownMenu.RadioGroup
    onValueChange={(next) => {
      sort = next === "top" ? "top" : "newest";
    }}
    value={sort}
  >
    {#if headed}
      <DropdownMenu.GroupHeading>{said.order}</DropdownMenu.GroupHeading>
    {/if}
    <DropdownMenu.RadioItem value="newest"
      >{said.newestFirst}</DropdownMenu.RadioItem
    >
    <DropdownMenu.RadioItem value="top"
      >{said.topOfPageFirst}</DropdownMenu.RadioItem
    >
  </DropdownMenu.RadioGroup>
{/snippet}

<!-- The lists as one switch: in the bar at its own width, or under it at the rail's. -->
{#snippet listSwitch(fill: boolean)}
  <BarSegments
    {fill}
    label={said.whichComments}
    onValueChange={(next) => {
      const order = lists.map((one) => one.value);
      listSwap.swap([], order.indexOf(next) > order.indexOf(filter) ? 1 : -1, {
        scroller: rowsBox,
      });
      filter = next;
    }}
    segments={lists.map((one) => ({
      value: one.value,
      label: one.name,
      count: counted(one.count),
    }))}
    value={filter}
  />
{/snippet}

<aside
  data-slot="comment-rail"
  aria-label={said.comments}
  data-layout={layout}
  class="relative flex min-h-0 w-xs max-w-full flex-col head-fade-scope data-[layout=beside]:h-full data-[layout=beside]:pb-items data-[layout=sheet]:w-full data-[layout=sheet]:flex-1"
  style:--rail-head="{headHeight}px"
>
  <!-- The bar and what stands under it (the lists, a composer or note
       opened from the bar, a lost link) float over the rows as one stack,
       the rows running to the rail's top beneath it: they clear it at rest
       by their top padding (`--rail-head`, the stack's height as laid out)
       and blur and fade under it as they scroll (HeadFade; DESIGN.md, The
       Title Bars Follow Liquid Glass Rule). -->
  <HeadFade
    band="var(--rail-head)"
    tint={layout === "beside" ? "glass-here" : "ground-here"}
  />
  <div
    class="absolute inset-x-0 top-0 z-2 flex flex-col"
    data-slot="rail-head"
    {@attach frameSize(
      (node: HTMLElement) => node.offsetHeight,
      (value) => {
        headHeight = value;
      }
    )}
  >
    <!-- One row: Close leading on the sheet, the centred title, the glass;
       searching, the field and its Cancel. The title names a part of the
       panel, so it stands a step under the panel's own (the head's Row, 16px):
       Label, 13px at 500, as HIG Typography sets macOS's Headline (13) for a
       pane's heading, at every width. -->
    <header
      data-slot="head"
      data-searching={searching || undefined}
      class="relative grid min-h-control-lg flex-none grid-cols-1 items-center px-items hit-gap-x-inside data-[layout=beside]:mt-items coarse:hit-gap-x-groups [&>*]:col-start-1 [&>*]:row-start-1"
      data-layout={layout}
    >
      {#if searching}
        <!-- The field opens from where Search stood, at the bar's trailing
             end, across the bar, the bar wiped away by the same edge (`wipe`). -->
        <div
          class="flex min-w-0 flex-1 items-center gap-inside coarse:gap-groups"
          data-slot="search-row"
          in:fieldIn
          out:fieldOut
        >
          <InputGroup.Root class="flex-1" look="bar">
            <InputGroup.Addon><IconSearch /></InputGroup.Addon>
            <InputGroup.Input
              aria-keyshortcuts="/"
              aria-label={said.searchComments}
              data-slot="search"
              onkeydown={(event: KeyboardEvent) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  if (query) {
                    query = "";
                  } else {
                    closeSearch();
                  }
                }
              }}
              placeholder={said.searchComments}
              type="search"
              bind:ref={searchField}
              bind:value={query}
            />
            {#if query}
              <InputGroup.Addon align="inline-end">
                <InputGroup.Button
                  aria-label={said.clearSearch}
                  onclick={() => {
                    query = "";
                    searchField?.focus();
                  }}
                  size="icon-xs"
                  title={said.clearSearch}><IconClose /></InputGroup.Button
                >
              </InputGroup.Addon>
            {/if}
          </InputGroup.Root>
          <!-- Cancel puts the search away (HIG, Search fields: a Cancel button
             beside the field), in words, so it never reads as the field's own
             Clear (×), which only empties it. -->
          <BarGlass form="group">
            <BarItem
              data-slot="cancel-search"
              form="words"
              label={said.cancelSearch}
              onclick={closeSearch}
              tip={false}>{said.cancelSearch}</BarItem
            >
          </BarGlass>
        </div>
      {:else}
        <!-- Where the lists' counts and the glass outgrow the row (a narrow
             phone, three figures), the glass takes a row of its own. -->
        <div
          class="flex min-w-0 flex-1 flex-wrap items-center gap-y-inside py-inside coarse:gap-x-inside"
          data-slot="bar-row"
          in:barIn
          out:barOut
        >
          <!-- Leading: Close, on the phone's sheet (HIG, Sheets: a sheet's
             Cancel or Close leads its bar), then the lists. While Send all
             stands, Search, + and Sort fold into More here (HIG, Toolbars:
             "an overflow menu" for what doesn't fit) and the lists stand
             under the bar: beside Send they ran beneath it. -->
          <div
            class="flex min-w-0 flex-auto items-center gap-inside coarse:gap-groups"
            data-slot="lead"
          >
            {#if layout === "sheet"}
              <BarGlass form="group">
                <BarItem
                  data-slot="close"
                  icon={IconClose}
                  label={said.closeComments}
                  onclick={onclose}
                />
              </BarGlass>
            {/if}
            <!-- The lists as a glass switch, leading (the owner's pin on the
               Working area: "open/resolved as a glass switch top left"), each
               with its count. Opened by its icon, the card needs no title. -->
            {#if !sending}
              {@render listSwitch(false)}
            {:else}
              <BarGlass form="group">
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger>
                    {#snippet child({ props })}
                      <BarItem
                        data-slot="more"
                        icon={IconMore}
                        label={said.more}
                        {props}
                        bind:ref={searchButton}
                      />
                    {/snippet}
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content aria-label={said.more} width="regular">
                    <DropdownMenu.Item onSelect={focusSearch}
                      ><IconSearch /><span>{said.searchComments}</span
                      ><DropdownMenu.Shortcut>/</DropdownMenu.Shortcut
                      ></DropdownMenu.Item
                    >
                    <DropdownMenu.Item onSelect={wholePage}
                      ><IconPlus /><span>{said.onWholePage}</span
                      ></DropdownMenu.Item
                    >
                    <DropdownMenu.Separator />
                    {@render orders(true)}
                  </DropdownMenu.Content>
                </DropdownMenu.Root>
              </BarGlass>
            {/if}
          </div>

          <div
            class="flex min-w-max flex-1 basis-0 items-center justify-end gap-inside coarse:gap-groups"
            data-slot="trail"
          >
            {#if !sending}
              <BarGlass form="group">
                <BarItem
                  aria-keyshortcuts="/"
                  icon={IconSearch}
                  keys="/"
                  label={said.searchComments}
                  onclick={focusSearch}
                  bind:ref={searchButton}
                />
                <!-- On a desk, a comment on the whole page: its composer
                   unfolds under the bar, inside the rail, as Send all's note
                   does: every field the bar opens takes the one place, at the
                   rail's width. -->
                <BarItem
                  expanded={besidePage ? pageOpen : undefined}
                  icon={IconPlus}
                  label={said.onWholePage}
                  onclick={wholePage}
                  open={besidePage ? pageOpen : undefined}
                />
                <!-- The order the rows come in, a menu from its symbol
                   (HIG, Toolbars: a menu for related choices). -->
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger>
                    {#snippet child({ props })}
                      <BarItem
                        data-slot="sort"
                        icon={IconSort}
                        label={said.sort}
                        {props}
                      />
                    {/snippet}
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content
                    align="end"
                    aria-label={said.order}
                    width="regular"
                  >
                    {@render orders(false)}
                  </DropdownMenu.Content>
                </DropdownMenu.Root>
              </BarGlass>
            {/if}
            {#if sending}
              <!-- Send all: the one prominent action, trailing (HIG, Toolbars:
               "Only specify one primary action, and put it on the trailing
               side"), its count what it sends; pressed, its note unfolds
               under the bar, whose own Send is then the one action and this
               one steps down to the outline. -->
              <Button
                aria-expanded={noting}
                aria-label={said.sendHeldLabel(held)}
                data-slot="send-held"
                onclick={() => {
                  if (noting) {
                    closeNote();
                    return;
                  }
                  noting = true;
                  noteRefused = null;
                  if (noting && pageOpen) {
                    onpageclose?.();
                  }
                }}
                shape="capsule"
                primary={noting ? undefined : primary}
                ><span>{said.send}</span><span class="num">{held}</span></Button
              >
            {/if}
          </div>
        </div>
      {/if}
    </header>
    {#if layout === "beside" && pageOpen && pageComposer}
      <!-- The whole page's composer, under the bar where + was pressed;
         under a finger its field stands clear of the bar's controls, so
         each keeps 44 tall to the midpoint between them (The 44 Touch
         Rule), as the held note's does. -->
      <Unfold class="flex-none"
        ><div
          class="flex flex-col px-inset pb-items coarse:pt-items"
          data-slot="page-composer"
        >
          {@render pageComposer()}
        </div></Unfold
      >
    {/if}
    {#if noting && held > 0 && note}
      <!-- Send all's note, under the bar where Send was pressed, as Delete
         asks under the card's bar: one note to the agent with everything
         held, its send glyph sending both, words or none. Escape, or Send
         in the bar again, puts it away as written. -->
      {const writing = $derived(note)}
      <Unfold class="flex-none"
        ><!-- svelte-ignore a11y_no_static_element_interactions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
        <!-- biome-ignore lint/a11y/noStaticElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
        <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: Escape is heard as it leaves the composer, whose field and buttons hold the focus -->
        <div
          class="px-inset py-items"
          data-slot="held-note"
          onkeydown={(event) => {
            if (event.key === "Escape" && !event.defaultPrevented) {
              event.preventDefault();
              event.stopPropagation();
              closeNote();
            }
          }}
        >
          <CommentComposer
            action={said.sendHeldCount(held)}
            draft={writing}
            onchange={onnote}
            onsubmit={(now) => sendHeldNow(writing, now)}
            optional
            placeholder={said.heldNoteHint}
            sendError={noteRefused ?? ""}
            to={noteTo}
            waits={down !== null}
          />
        </div></Unfold
      >
    {/if}
    {#if sending && !searching}
      <!-- The lists while Send all holds the bar's end: a row of their own,
           each an even share of what the counts leave. -->
      <Unfold class="flex-none"
        ><div class="px-items pb-inside coarse:pt-items" data-slot="lists">
          {@render listSwitch(true)}
        </div></Unfold
      >
    {/if}
    {#if down !== null && failed === null}
      <!-- A link stands lost: said above the rows, which stand as last read, with what closed it under Show details. -->
      <RowFault
        data-pin-list-down
        again={onretry}
        class="shrink-0"
        room="px-inset py-inside"
        details={down}
        end="var(--spacing-items)"
        indent="var(--spacing-items)"
        reason={previewWords.notReachingLine}
      />
    {/if}
  </div>
  <!-- No scrollbar of its own: its edge fades say there is more, and its
       width never changes as the list outgrows the rail (a scrollbar
       there stood beside the page as a stray one, the owner's note on
       Beside the page). -->
  <div
    data-slot="rows"
    data-fits={(layout === "sheet" && rowsFit) || undefined}
    class="kit-edge-fade-block relative no-scrollbar min-h-0 flex-auto overflow-y-auto pt-(--rail-head) head-fade-scroller data-fits:touch-none"
    {@attach rowsRun}
    onscroll={(event) => {
      scroll = event.currentTarget.scrollTop;
    }}
    style:--fault-indent="var(--spacing-items)"
    style:--fault-end="var(--spacing-items)"
  >
    {#if hold === "quiet"}
      <!-- Inside the wait's grace: its plain surface (The Real Wait Rule). -->
    {:else if failed !== null}
      <RowFault
        data-pin-list-failed
        again={onretry}
        room="px-inset py-items"
        reason={words.commentsNotRead(failed)}
      />
    {:else}
      <!-- Reading, the rows most comments are as their skeleton (The Row
           Dress Rule), at that row's height, so the list holds still as it
           lands; SkeletonOf hands over to the rows in place. -->
      <SkeletonOf
        label={waitWords.comments}
        bones={commentRowsBones}
        empty={commentRowsEmpty}
        loading={hold === "reading"}
        place="files:comment-rows"
        typical={{ count: 3 }}
      >
        <div
          data-slot="pin-list-read"
          class="relative isolate py-inside"
          {@attach keepScroll}
        >
          {#if searchedGroups}
            {#if searchedGroups.length > 0}
              {#each searchedGroups as group (group.value)}
                <!-- The list each hit is in, named over its hits. -->
                <h3
                  class="m-0 px-inset pt-items pb-inside text-tx-2 type-meta first:pt-0"
                  data-slot="hits-in"
                >
                  {group.name} <span class="num">{group.pins.length}</span>
                </h3>
                <ol class="m-0 flex list-none flex-col gap-0 p-0">
                  {#each group.pins as pin (pin.id)}
                    {@render boundedRow(pin)}
                  {/each}
                </ol>
              {/each}
            {:else}
              <p
                data-slot="pin-list-empty"
                class="m-0 px-inset py-items text-tx type-label"
              >
                {said.noMatch(asked.trim())}
              </p>
            {/if}
          {:else}
            <!-- Another list chosen swaps the lists as the app swaps a view
               (motion/list-swap, the model list's and the home's switch):
               the old one leaves the way the choice moved from, held where it
               stood over this box's top, the new one comes in from the side
               it moved toward; an empty list swaps the same way. -->
            <div class="relative">
              {#key filter}
                <div transition:listSwap.view>
                  {#if filter === "open" && unsent.size > 1}
                    <!-- Everything unsent from before an update, let go at once. -->
                    <div
                      class="flex flex-col gap-items px-inset pb-inside"
                      data-slot="unsent"
                    >
                      <div class="flex justify-end">
                        <Button
                          label={said.deleteUnsent(unsent.size)}
                          onclick={askDeleteUnsent}
                          size="sm"
                          variant="neutral"
                        />
                      </div>
                      <AskHere asker={asks} at="unsent" />
                    </div>
                  {/if}
                  {#if shown.length > 0 || drafted}
                    <ol class="m-0 flex list-none flex-col gap-0 p-0">
                      {#if drafted}
                        <PinRow
                          aged={false}
                          back={{ kind: "held" }}
                          leave={rowOut}
                          need="held"
                          onhover={() => undefined}
                          onopen={onopendraft}
                          onretry={() => undefined}
                          pin={drafted}
                          title={said.offPage(awayOf(drafted.id))}
                        />
                      {/if}
                      {#each shown as pin (pin.id)}
                        {@render boundedRow(pin)}
                      {/each}
                    </ol>
                  {:else}
                    <p
                      data-slot="pin-list-empty"
                      class="m-0 px-inset py-items text-tx type-label"
                    >
                      {filter === "open" ? said.noneOpen : said.noneResolved}
                    </p>
                  {/if}
                </div>
              {/key}
            </div>
          {/if}
        </div>
      </SkeletonOf>
    {/if}
  </div>
</aside>
