<script lang="ts">
  import { newAnswer, type Pin, type Said } from "@cawco/core/comments/model";
  import { named as knownName } from "@cawco/core/named";
  import { pinName } from "@cawco/core/pin-name";
  /**
   * A comment pin's chip, wherever the dashboard draws one, and the one way
   * its thread opens: an agent's `[label](cawco:pin/<artifact>/<number>)` in
   * written words (core references.ts, the registry's `pin` element), and
   * the comment a `comment_reply` or `comment_resolve` call answered, under
   * the call's line (ToolGroup, `answer`). Both are the inline chip (ui/chip
   * `inline`) with the pin's pill as its mark, in its state. In written
   * words its label is what the pin stands on (core pin-name.ts), read as
   * the chip is first drawn, else the written label, and kept from then on;
   * its name says its state ("Pin 12 on When", "· resolved", "· its element
   * is gone", ", New answer"), and the pill wears the needs-you dot while an
   * answer there is unread (core `newAnswer`). Under a call it reads "Your
   * comment on <page>" and its state ("· answered", "· resolved"), like any
   * tool call's chip (the owner, 10-26: "just like any tool call I can click
   * the chip to view the comment thread and reply").
   *
   * Pressing it, or resting a mouse on it for `--duration-slow`, opens the
   * thread: on a desk and a tablet the house hover panel (HoverPanel) under
   * the chip, over it where the room under it is short; on a phone the
   * thread's bottom sheet (ThreadSheet). It holds the page's name with Open
   * where it is, which brings the page to the front of the panel at the pin
   * (reference-open), then the pin's thread card (PinCard `fromChip`: his
   * comment, every reply, Resolve or Reopen, Close, the reply). The card
   * joins the page's doc while it is open, as a preview's pane does: replies
   * arrive in it live, and his reply and his resolve are written there. The
   * reply takes the keyboard only when he reaches for it.
   *
   * Opened from the keys, the focus goes to Open where it is; a press
   * outside it and the chip, Escape, the chip scrolling out of view or the
   * page navigating puts it away (ChipPanel's rules, HoverPanel's own).
   */
  import { pinReference } from "@cawco/core/references";
  import { commentWords } from "@cawco/core/words/comments";
  import { previewWords } from "@cawco/core/words/preview";
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Chip } from "#lib/components/ui/chip/index.js";
  import { topLayer } from "#lib/components/ui/top-layer.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { IconArrowUpRight, IconComment } from "#lib/icons.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { ARTIFACT_GLYPH } from "./artifact-glyph";
  import {
    artifactNamed,
    holdArtifact,
    pinNamed,
  } from "./artifact-names.svelte";
  import HoverPanel from "./HoverPanel.svelte";
  import { pressOutside } from "./press-outside";
  import {
    type ArtifactDoc,
    type ArtifactView,
    type DocSync,
    joinArtifact,
  } from "./preview/artifact-doc";
  import { type HeldDraft, holdDraft } from "./preview/comment-drafts.svelte";
  import PinCard from "./preview/PinCard.svelte";
  import { markState } from "./preview/PinMark.svelte";
  import { pinQuestions } from "./preview/pin-questions";
  import ThreadSheet from "./preview/ThreadSheet.svelte";
  import { previewTabHref } from "./preview/tab-href";
  import RowFault from "./RowFault.svelte";
  import { type Reader, readerSkills } from "./reader-skills.svelte";
  import { openReference } from "./reference-open.svelte";
  import { refusals } from "./refusals.svelte";
  import { noteChange } from "./repeated-keys";
  import { sessionHere } from "./session-here";
  import { sessionTitle } from "./session-names.svelte";
  import { setSkills, skillsOf } from "./skill-chips";

  let {
    id,
    label = "",
    answer = false,
    comment,
  }: {
    id: string;
    label?: string;
    /** The comment a call answered, under its line: "Your comment on <page>" and its state. */
    answer?: boolean;
    /** What the person wrote there, as the chip's words in place of what the pin stands on: a comment a question waits on (transcript/WorkedOn). */
    comment?: string;
  } = $props();
  const here = sessionHere();
  const panelId = $props.id();

  const named = $derived(pinReference(id));
  const page = $derived(named ? artifactNamed(named.artifact) : null);

  /** The skills of the session the thread's words go to, which its comments name (none read until the thread draws one). */
  const reader = $derived<Reader | null>(
    page ? { session: page.instanceId } : null
  );
  const heardSkills = $derived(skillsOf(readerSkills(reader)));
  setSkills(() => heardSkills);

  /** The page's doc while the thread is open, and what it says. */
  let doc = $state<ArtifactDoc | null>(null);
  let view = $state.raw<ArtifactView | null>(null);
  /** Whether the page's doc is held yet, or why it couldn't be. */
  let sync = $state<DocSync>({ state: "reading" });
  /** The pin: as the open doc holds it, else as the chips' store read it. */
  const pin = $derived<Pin | null>(
    view?.pins.find((one) => one.number === named?.number) ?? pinNamed(id)
  );
  const stateWord = $derived(pin?.resolvedAt ? "resolved" : "answered");
  /*
   * In written words, what the pin stands on as its first paint draws it,
   * kept (DESIGN.md, Inline chip: it keeps its words and box from its first paint): opening
   * its thread and the doc loading never rewrite it, so the chip keeps its
   * words and its width. Its state stays live; none of it moves its width.
   */
  const standsOn = untrack(() => {
    const first = pinNamed(id);
    return first ? pinName(first) : label;
  });
  const words = $derived.by(() => {
    if (!answer) {
      return comment || standsOn;
    }
    return page ? `Your comment on ${page.title}` : label || "Your comment";
  });
  const unread = $derived(!answer && !!pin && newAnswer(pin));
  /** Its name, its state in words. */
  const title = $derived.by(() => {
    if (answer) {
      return `${words}, ${stateWord}`;
    }
    const number = named?.number ?? 0;
    let said = `Pin ${number} on ${words}`;
    if (pin?.resolvedAt) {
      said = `Pin ${number}, resolved`;
    } else if (pin?.movedAt) {
      said = `Pin ${number}, its element is gone`;
    }
    return unread ? `${said}, ${commentWords.newAnswer}` : said;
  });
  const Glyph = $derived(ARTIFACT_GLYPH[page?.kind ?? "page"]);

  /** A phone: under 640px, the product's phone line; its thread is the bottom sheet. */
  const phone = new MediaQuery(PHONE_QUERY);
  /** A mouse: resting on the chip opens it too. */
  const fine = new MediaQuery("(hover: hover) and (pointer: fine)");

  let chip = $state<HTMLElement>();
  let open = $state(false);
  /**
   * The phone's sheet, put away and still sliding down: it stays drawn until
   * it has (ThreadSheet `onclosed`), and opened again before then the same
   * sheet turns back up.
   */
  let sheetClosing = $state(false);
  /**
   * The thread opens or is put away, said to the page's change notes as it
   * happens (repeated-keys.ts), so a list that breaks in the flush after
   * names it.
   */
  function show(next: boolean): void {
    if (next !== open) {
      noteChange(next ? "comment popover opened" : "comment popover closed");
    }
    if (open && !next && phone.current) {
      sheetClosing = true;
    }
    asked ||= next;
    open = next;
  }
  /** Where the panel stands in the viewport: under the chip, or over it where the room under it is short. */
  let place = $state<{
    x: number;
    y: string;
    room: string;
    span: number;
    /** The panel's edge nearest the chip: `top` under it, `bottom` over it. */
    edge: "top" | "bottom";
  }>({ x: 0, y: "0px", room: "0px", span: 0, edge: "top" });
  /**
   * The thread's reply, held from the first time it is opened here for as
   * long as the chip stands: the one the page's panel holds for the same
   * thread (preview/comment-drafts), kept across a reload.
   */
  let asked = $state(false);
  let reply = $state.raw<HeldDraft | null>(null);
  const thread = $derived(
    asked && named && pin ? `${named.artifact} ${pin.id}` : null
  );
  $effect.pre(() => {
    if (!thread) {
      return;
    }
    const [artifact = "", key = ""] = thread.split(" ");
    const held = untrack(() => holdDraft(artifact, key));
    reply = held;
    return () => held.release();
  });
  let problem = $state<string | null>(null);

  /** A token's length in px, as the root computes it. */
  const px = (name: string): number =>
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(name)
    );

  function stand(): void {
    if (!chip) {
      return;
    }
    const box = chip.getBoundingClientRect();
    const inset = px("--spacing-items");
    const gap = px("--spacing-inside");
    const span = innerWidth - 2 * inset;
    const widest = Math.min(110 * px("--spacing"), span);
    const x = Math.round(
      Math.max(inset, Math.min(box.left, innerWidth - widest - inset))
    );
    const under = innerHeight - box.bottom - gap - inset;
    const over = box.top - gap - inset;
    // Under the chip; over it only where the room under it is short and the
    // room over it is more. Over it, the panel stands its own height (the
    // 100%, which the panel's translate reads) above the chip.
    if (under >= px("--container-xs") || under >= over) {
      place = {
        x,
        y: `${Math.round(box.bottom + gap)}px`,
        room: `${Math.round(under)}px`,
        span,
        edge: "top",
      };
    } else {
      place = {
        x,
        y: `calc(${Math.round(box.top - gap)}px - 100%)`,
        room: `${Math.round(over)}px`,
        span,
        edge: "bottom",
      };
    }
  }

  /**
   * What the open thread joins: the page's session and its id, as one string,
   * so only a change of either joins again (the chips' store answers the
   * page anew as panes hold and let go of it).
   */
  const joining = $derived(
    open && named && page ? `${page.instanceId} ${named.artifact}` : null
  );
  /** The page's doc, joined while the thread is open: its replies live, his written there. */
  $effect(() => {
    const at = joining;
    if (!at) {
      return;
    }
    const [session = "", artifactId = ""] = at.split(" ");
    // Every chip naming this artifact reads the open thread's doc live: what
    // is seen here clears their dots too (artifact-names.svelte.ts).
    const hold = holdArtifact(artifactId);
    const joined = untrack(() =>
      joinArtifact(
        session,
        artifactId,
        (next) => {
          view = next;
          hold.show({ pins: next.pins, choices: next.choices });
        },
        (next) => {
          sync = next;
        },
        (why) => {
          problem = why;
        }
      )
    );
    doc = joined;
    return () => {
      joined.destroy();
      hold.release();
      doc = null;
      view = null;
      sync = { state: "reading" };
    };
  });
  // The open thread is looked at: what the agent answered there is seen.
  $effect(() => {
    const shown = view?.pins.find((one) => one.number === named?.number);
    if (open && doc && shown) {
      untrack(() => doc?.see(shown.id));
    }
  });

  // While it stands open: a press outside it and the chip, or Escape, puts it
  // away; scrolling keeps it at its chip, and a chip scrolled out of view puts
  // it away. The sheet goes by its own Close, Escape or a drag down.
  $effect(() => {
    if (!open || phone.current) {
      return;
    }
    const panel = document.getElementById(panelId);
    const stop = panel
      ? pressOutside(panel, (event) => {
          if (!(event.target instanceof Node && chip?.contains(event.target))) {
            show(false);
          }
        })
      : () => undefined;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        close(true);
      }
    };
    let frame = 0;
    const follow = (event: Event) => {
      if (
        frame ||
        (event.target instanceof Node && panel?.contains(event.target))
      ) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = chip?.getBoundingClientRect();
        if (
          !(box && chip?.isConnected) ||
          box.bottom <= 0 ||
          box.top >= innerHeight
        ) {
          show(false);
          return;
        }
        stand();
      });
    };
    window.addEventListener("keydown", key);
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => {
      stop();
      window.removeEventListener("keydown", key);
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
      cancelAnimationFrame(frame);
    };
  });

  function close(refocus: boolean): void {
    show(false);
    if (refocus) {
      chip?.focus();
    }
  }

  async function press(event: MouseEvent): Promise<void> {
    clearTimeout(restTimer);
    if (open) {
      show(false);
      return;
    }
    stand();
    problem = null;
    show(true);
    // Opened from the keys (a click with no pointer), the focus goes in to its first act.
    if (event.detail === 0) {
      await tick();
      document
        .querySelector<HTMLElement>(
          `[data-comment-chip-panel="${panelId}"] [data-open-where]`
        )
        ?.focus();
    }
  }

  /* Resting a mouse on the chip opens it after --duration-slow; a finger presses. */
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  function rest(): void {
    clearTimeout(restTimer);
    if (!fine.current || open || !pin) {
      return;
    }
    restTimer = setTimeout(() => {
      stand();
      problem = null;
      show(true);
    }, dur("--duration-slow"));
  }
  $effect(() => () => clearTimeout(restTimer));

  /** Where Open where it is's last press was refused: said beside the chip, kept through a reload. */
  const refKey = $derived(`ref:${id}:pin`);
  async function openWhere(): Promise<void> {
    if (!named) {
      return;
    }
    const key = refKey;
    show(false);
    const refused = await openReference(
      named.artifact,
      { pin: named.number },
      here?.()
    );
    if (refused) {
      refusals.set(key, { reason: refused });
    } else {
      refusals.delete(key);
    }
  }

  /** His reply, in the thread on the page's doc; a resolved thread it reopens. */
  function send({ draft, keeping }: HeldDraft, said: Said): void {
    const shown = pin;
    if (!(doc && shown && view)) {
      problem =
        sync.state === "failed" || sync.state === "lost"
          ? `The reply wasn't kept: ${sync.why}`
          : "The page's comments are still loading, so the reply wasn't kept. Send it again in a moment.";
      if (draft.unsent) {
        draft.fill(draft.unsent);
        draft.settle();
      }
      return;
    }
    problem = doc.reply(shown.id, said);
    if (problem === null) {
      // Said: the words are in the thread, whatever becomes of its reopening.
      draft.settle();
      keeping.end();
      if (shown.resolvedAt) {
        problem = doc.resolve(shown.id, false);
      }
    } else if (draft.unsent) {
      draft.fill(draft.unsent);
      draft.settle();
    }
  }
  function resolve(resolved: boolean): void {
    const shown = pin;
    if (!(doc && shown && view)) {
      return;
    }
    problem = doc.resolve(shown.id, resolved);
  }
</script>

{#snippet card(shown: Pin, held: HeldDraft, sheet = false)}
  <!-- What the thread is on, and the way to it there. -->
  <div
    class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-inside px-inset type-meta text-tx-2"
    data-doc={sync.state}
    data-slot="thread-where"
  >
    <span class="mark-line flex min-w-0 flex-1 items-center mark-inside">
      <Glyph aria-hidden="true" class="size-icon-16 flex-none" data-box />
      <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        >{page?.title ?? ""}</span
      >
    </span>
    <Button
      data-open-where
      icon={IconArrowUpRight}
      label="Open where it is"
      onclick={openWhere}
      pad="none"
      size="sm"
      variant="link"
    />
  </div>
  <PinCard
    nameOf={({ id, name }) => knownName(sessionTitle(id) ?? name)}
    draft={held.draft}
    fromChip
    link={`${location.origin}${previewTabHref(named?.artifact ?? "", { pin: shown.number })}`}
    marked={false}
    name={pinName(shown)}
    onclose={() => close(true)}
    ondelete={() => Promise.resolve()}
    ondeletereply={(entry) => {
      const refused = doc
        ? doc.deleteReply(shown.id, entry)
        : previewWords.lostComments.replyDeleted;
      return refused ? Promise.reject(new Error(refused)) : Promise.resolve();
    }}
    onfind={openWhere}
    onplace={() => undefined}
    ondraft={() => held.keeping.changed()}
    onreply={(said) => send(held, said)}
    onresolve={resolve}
    onretry={() => undefined}
    parent={null}
    pin={shown}
    {problem}
    questions={pinQuestions(shown)}
    {sheet}
    to={reader}
    waits={sync.state === "lost"}
  />
{/snippet}

<!-- The chip stands in a line of text as a word does (ui/chip `inline`):
     the pin's numbered mark in its lead, its words, and an answered pin's
     state in its trail. -->
{#snippet pinLead()}
  <!-- The comment glyph in the chip's raised lead, as any chip's mark
       stands; the pin's number is its status,
       in the trail (the owner's pin on the pin chip: "put the count in
       status and the comment icon in the first slot"). -->
  <IconComment class="block size-full" data-lead-glyph />
{/snippet}
{#snippet pinTrail()}
  <span class="num text-tx-2" data-slot="state">{named?.number ?? ""}</span>
  {#if answer}
    <span class="text-tx-2">{stateWord}</span>
  {/if}
{/snippet}
<Chip
  aria-controls={panelId}
  aria-expanded={open}
  aria-haspopup="dialog"
  aria-label={title}
  as="button"
  data-comment-chip={id}
  data-opens-artifact={named?.artifact}
  data-pin-chip={answer ? undefined : id}
  data-state={pin ? markState(pin) : undefined}
  data-unread={unread || undefined}
  lead={pinLead}
  name={words}
  onclick={press}
  onpointerenter={rest}
  onpointerleave={() => clearTimeout(restTimer)}
  trail={pinTrail}
  type="button"
  variant="inline"
  bind:ref={chip}
/><RowFault
  again={openWhere}
  inline
  class="max-w-full"
  data-reference-refused
  reason={refusals.reason(refKey)}
/>{#if pin && phone.current}
  <!-- A phone: the thread's bottom sheet, over the conversation, on the window's foot. -->
  <div
    class="pointer-events-none fixed inset-0 z-(--layer-float)"
    data-comment-chip-panel={panelId}
    id={panelId}
    {@attach topLayer}
  >
    {#if open || sheetClosing}
      <ThreadSheet
        label={words}
        onclose={() => close(false)}
        onclosed={() => {
          if (!open) {
            sheetClosing = false;
          }
        }}
        flush
        {open}
        tall
      >
        {#if reply}
          {@render card(pin, reply, true)}
        {/if}
      </ThreadSheet>
    {/if}
  </div>
{:else if pin}
  <HoverPanel
    aria-label={words}
    data-comment-chip-panel={panelId}
    edge={place.edge}
    flush
    id={panelId}
    key={open ? id : null}
    onclose={() => close(false)}
    role="dialog"
    side="right"
    style="--x: {place.x}px; --y: {place.y}; --origin: 0px; --room: {place.room}; --span: {place.span}px"
  >
    {#snippet children()}
      <div
        class="flex min-h-0 min-w-0 w-(--thread-w) max-h-(--thread-h) flex-col gap-items"
        data-slot="thread-panel"
        style:--thread-h={"calc(var(--room) - 2 * var(--inset) - 2 * var(--border-w))"}
        style:--thread-w="calc(min(calc(var(--spacing) * 110), {place.span}px) -
        2 * var(--border-w))"
      >
        {#if reply}
          {@render card(pin, reply)}
        {/if}
      </div>
    {/snippet}
  </HoverPanel>
{/if}
