<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * Caw's panel on the project's page (CawFloat): the project's
   * conversation, a session like any other drawn by SessionPane, docked, so
   * it is the transcript's own rows and the session Composer at its foot,
   * with its commands, mentions and skills.
   *
   * - It shows the project's newest conversation (CawLead `conversation`:
   *   a session a person or the project started there), or the hero when
   *   there is none: "What's next for <project>?" under a new conversation's
   *   glyph, the project's suggestions as rows under it. It draws no Caw: his
   *   seat on the page is the one live Caw (DESIGN.md, The Flock Rule). A suggestion puts its words in the
   *   composer; nothing is sent. The first words start a conversation
   *   (conversation.ts), or, where Ask Caw found his conversation cold or
   *   over its token cap, go on it from a summary (hub caw-ask.ts); the
   *   panel shows it.
   * - It carries no title (DESIGN.md, The Title Bars Follow Liquid Glass
   *   Rule: a column opened by its name): Session details, New conversation
   *   and Open as tab float over the conversation as one glass group, and
   *   the phone sheet's Close (a desk's Hide Caw) as one of its own, over
   *   the hero too. A new conversation's hero leads its bar with the way
   *   back to the conversation it took the place of, by its title. Session details opens the
   *   session's card (SessionDetails); on the conversation the project's
   *   events reach, its harness and model are the project's (ModelSection).
   * - Its two tabs (decision page `onboarding-design`, card `artifact-open`):
   *   Assistant, the conversation; Preview, what the conversation shows (a
   *   preview, a canvas, a component, a page: PreviewPane, the same pane a
   *   session's split holds). The switch stands at the bar's top right
   *   while there is something to show, in his bar and in the preview's own
   *   bar (`switchAt`; leading the bar is the other option on the card); Caw showing something brings it to
   *   the front, and the panel widens as Preview opens (the page's grid reads
   *   `lead.tab`, CawFloat). On Preview the pane's own head is the panel's one
   *   bar, the switch at its end (The Title Bars Follow Liquid Glass Rule).
   *   The conversation stays mounted under it, so going back loses nothing.
   * - While Caw sets the project up, his setup element stands at the
   *   transcript's end (`setup`, SetupWell), and the questions the board
   *   draws are not lent to the composer (`asksElsewhere`).
   */
  import { HARNESSES, type HarnessKind } from "@cawco/core/harness/kinds";
  import { machineLabel } from "@cawco/core/machine-names";
  import { CAW_NO_MACHINE } from "@cawco/core/project-conversation";
  import {
    type ProjectSuggestions,
    suggestionsAt,
    suggestionsShown,
  } from "@cawco/core/project-suggestions";
  import { startedInOf } from "@cawco/core/protocol";
  import { resolveSessionTitle } from "@cawco/core/title";
  import { commonWords } from "@cawco/core/words/common";
  import { cawPanelWords } from "@cawco/core/words/onboarding";
  import { conversationWords } from "@cawco/core/words/project-conversation";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { connectionStore } from "#lib/cawco/hub/socket.svelte.js";
  import { rowHref } from "#lib/cawco/links.js";
  import { previewPaneModule } from "#lib/cawco/preview/preview-pane-module.js";
  import { readStages, tellSuggestionSent } from "#lib/cawco/project-tasks.js";
  import RegionBoundary from "#lib/cawco/RegionBoundary.svelte";
  import SessionPane from "#lib/cawco/SessionPane.svelte";
  import type { SendExtras } from "#lib/cawco/send-store.js";
  import { asksStore } from "#lib/cawco/stores/asks.svelte.js";
  import { boardStore, rowById } from "#lib/cawco/stores/board.svelte.js";
  import { previewsStore } from "#lib/cawco/stores/previews.svelte.js";
  import type { HeldSend } from "#lib/cawco/stores/session-start.svelte.js";
  import type { PendingPermission } from "#lib/cawco/stores/sessions.svelte.js";
  import { tickersStore } from "#lib/cawco/stores/tickers.svelte.js";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import FootFade from "#lib/cawco/transcript/FootFade.svelte";
  import TranscriptWaiting from "#lib/cawco/transcript/TranscriptWaiting.svelte";
  import SessionDetails from "#lib/cawco/workspace/SessionDetails.svelte";
  import {
    Alert,
    AlertAction,
    AlertDescription,
  } from "#lib/components/ui/alert/index.js";
  import {
    BarFloat,
    BarGlass,
    BarItem,
  } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import {
    IconChevronLeft,
    IconClose,
    IconListRows,
    IconMoveTab,
    IconPlus,
  } from "#lib/icons.js";
  import { crossIn } from "#lib/platform/arrives.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import LateModule from "#lib/platform/LateModule.svelte";
  import { barGlass } from "../bar-glass.svelte";
  import { runsFrom } from "../caw-settings/caw-settings";
  import RunsAs from "../caw-settings/RunsAs.svelte";
  import { installedOn } from "../harness-offer.svelte";
  import { dropStart } from "../spawn/parked.svelte";
  import CawAtWork from "./CawAtWork.svelte";
  import ConversationHero from "./ConversationHero.svelte";
  import type { CawLead } from "./caw-lead.svelte";
  import {
    cawStartsOf,
    continueCaw,
    makeHis,
    startConversation,
  } from "./conversation";
  import SetupWell from "./SetupWell.svelte";
  import StartWays from "./StartWays.svelte";
  import { handedOver, type SetupProgress } from "./setup-progress";

  let {
    lead,
    projectId,
    projectName,
    sheet = false,
    setup = null,
    asksElsewhere,
    switchAt = "end",
  }: {
    lead: CawLead;
    projectId: string;
    projectName: string;
    /**
     * In the phone's bottom sheet (CawFloat): the panel's bar is the sheet's
     * one bar, so it carries the sheet's Close at its trailing edge.
     */
    sheet?: boolean;
    /** How far he has got setting the project up, while he drafts it in this conversation (SetupWell); null otherwise. */
    setup?: SetupProgress | null;
    /** The asks the board draws instead of the composer (SessionPane `asksElsewhere`). */
    asksElsewhere?: (request: PendingPermission) => boolean;
    /**
     * Where Assistant | Preview stands (decision page `onboarding-design`,
     * card `artifact-open`): at the bar's end, top right, as the person
     * asked; or leading it, where it never moves between the tabs.
     */
    switchAt?: "start" | "end";
  } = $props();

  // --- the conversation on show -------------------------------------------------

  /** The conversation this panel started, shown until the project's newest is it. */
  let chosen = $state<string | null>(null);
  /** New conversation was asked for: the hero shows until its first words start one. */
  let fresh = $state(false);
  /** The conversation on show as New conversation was asked for: the hero's way back to it; null with none. */
  let left = $state<string | null>(null);
  /**
   * The standing conversation the hero's first words go on from a summary
   * (Ask Caw found it cold or over its token cap, CawLead `wants`); null:
   * they start a new one.
   */
  let continues = $state<string | null>(null);
  $effect(() => {
    if (chosen && lead.conversationId === chosen) {
      chosen = null;
    }
  });
  /**
   * The conversation on show: the one this panel started, else the one a
   * start is making (CawLead `startingId`, drawn from its first moment), else
   * the project's newest. A start is drawn in the conversation itself, as
   * every session's start and work are: the person's words, then him at
   * work after them; a move or a restart says so in its own line there.
   */
  const shown = $derived(
    fresh ? null : (chosen ?? lead.startingId ?? lead.conversationId)
  );
  /** The conversation on show is one a start is still making: nothing reads it until the start has named it (SessionPane `unborn`). */
  const unborn = $derived(shown !== null && shown === lead.startingId);
  /**
   * He is at work in the conversation on show: a turn of his under way, or
   * his start making it (the person's words drawn, his session on its way).
   * He stands after its rows (CawAtWork) in the bare working line's place.
   */
  const atWork = $derived(
    shown !== null && (unborn || asksStore.busyOf(shown))
  );
  /** Waiting on you while at work: a question of his holds him. */
  const heldOnYou = $derived(
    shown !== null && asksStore.activityOf(shown) === "blocked"
  );
  /** What he is on now, under him: the tool under way, else at work. */
  const doing = $derived.by(() => {
    if (heldOnYou) {
      return conversationWords.status.waiting;
    }
    const tool = shown ? asksStore.currentToolOf(shown) : null;
    return tool
      ? [tool.name, tool.glance].filter(Boolean).join(": ")
      : conversationWords.status.working;
  });
  function newConversation() {
    if (!fresh) {
      left = shown;
    }
    fresh = true;
    continues = null;
    chosen = null;
    lead.draft.focusWanted = true;
  }
  /** Back from the hero to the conversation it took the place of, as it was. */
  function backToLeft() {
    chosen = left;
    fresh = false;
    left = null;
  }
  /** The conversation the hero took the place of, by its title, as every surface names a session. */
  const leftTitle = $derived.by(() => {
    const row = left ? rowById(left) : undefined;
    return row
      ? resolveSessionTitle({
          title: row.title,
          cwd: startedInOf(row),
          id: row.id,
        })
      : conversationWords.lastConversation;
  });
  // Ask Caw and the views bar's "+": his conversation as it stands, or the
  // hero, its composer taking the caret, whether the panel was drawn then
  // or opens with it (CawLead `wants`).
  $effect(() => {
    const { wants } = lead;
    if (wants) {
      untrack(() => {
        lead.wants = null;
        if (wants.show === "conversation") {
          fresh = false;
          continues = null;
          chosen = null;
          left = null;
        } else {
          newConversation();
          ({ continues } = wants);
        }
      });
    }
  });
  /** A send that carried a suggestion pressed into this panel's composer takes it out of the project's set. */
  function sentWith() {
    const pressed = lead.draft.takePressed();
    if (pressed) {
      tellSuggestionSent(projectId, pressed.text).catch(() => undefined);
    }
  }

  // --- Assistant and Preview ----------------------------------------------------

  /**
   * The conversation on show has something to show: Preview stands beside
   * Assistant. (A project's setup page is never in it: the hub opens it in
   * no panel, the project's page draws it; core `setupLanding`.)
   */
  const previewOpen = $derived(
    shown !== null && previewsStore.previews[shown]?.state === "open"
  );
  // Caw showing something brings Preview to the front, and so does a card
  // of his pressed in the transcript: each a reveal (client `revealPreview`),
  // said only for a show heard after the page's first read, so what stood
  // open as the page came leaves the panel on his conversation. Counted per
  // conversation: another one coming on show is no reveal. With nothing left
  // to show the panel is his conversation.
  let revealsSeen = untrack(() => ({
    count: shown ? previewsStore.previewRequests[shown] : undefined,
    id: shown,
  }));
  $effect(() => {
    const id = shown;
    const count = id ? previewsStore.previewRequests[id] : undefined;
    const open = previewOpen;
    untrack(() => {
      const seen = revealsSeen;
      revealsSeen = { count, id };
      if (!open) {
        lead.tab = "assistant";
      } else if (id !== null && seen.id === id && count !== seen.count) {
        lead.tab = "preview";
      }
    });
  });
  const onPreview = $derived(previewOpen && lead.tab === "preview");

  // --- the setup element -----------------------------------------------------------

  // He is drawn in his setup element while it stands with the panel open:
  // the seat stands empty meanwhile, and he goes back to it as it goes.
  $effect(() => {
    const here =
      lead.open &&
      !onPreview &&
      ((setup !== null && !handedOver(setup)) || (setup === null && atWork));
    lead.inPanel = here;
    return () => {
      lead.inPanel = false;
    };
  });

  /** Caw is off: the hero says he acts only when you write to him. */
  const off = $derived(lead.on === false);

  // --- the session's card ---------------------------------------------------------

  const fine = new MediaQuery("(hover: hover) and (pointer: fine)");
  let cardOpen = $state(false);
  let cardPinned = $state(false);
  let cardAnchor = $state<HTMLElement | null>(null);
  let cardTimer: ReturnType<typeof setTimeout> | undefined;
  /** As a session tab's card: a pointer resting 350ms opens it, leaving for 250ms closes it, a press keeps it. */
  function cardRest(event: PointerEvent) {
    if (!fine.current || event.pointerType !== "mouse" || cardPinned) {
      return;
    }
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => {
      cardOpen = true;
    }, 350);
  }
  function cardLeave() {
    clearTimeout(cardTimer);
    if (!cardPinned) {
      cardTimer = setTimeout(() => {
        cardOpen = false;
      }, 250);
    }
  }
  function cardPress() {
    clearTimeout(cardTimer);
    if (cardOpen && cardPinned) {
      cardOpen = false;
      cardPinned = false;
      return;
    }
    cardOpen = true;
    cardPinned = true;
  }
  function cardClose() {
    clearTimeout(cardTimer);
    cardOpen = false;
    cardPinned = false;
  }
  $effect(() => () => clearTimeout(cardTimer));

  /** A model was picked in the card: its pending and refusal are the card's model line. */
  let choosing = $state(false);
  /**
   * On the conversation the project's events reach, its harness and model
   * are the project's settings (the project's row): a model picked on
   * another harness's rail moves it to the two together. Any other
   * conversation's card is its own session's.
   */
  const kept = $derived(
    lead.harness &&
      shown !== null &&
      shown === lead.project?.conversationInstanceId
      ? {
          // With none chosen, the one this conversation runs on, whoever has
          // signed in since.
          harness:
            (lead.view?.harnessChosen === false &&
              lead.conversation?.harness) ||
            lead.harness,
          model: lead.model,
          // A conversation runs on every harness CawCo runs.
          harnesses: [...HARNESSES],
          onchoose: ({
            harness,
            model,
          }: {
            harness: HarnessKind;
            model: string;
          }) => {
            choosing = true;
            lead.configure({ harness, model: model || null });
          },
          pending: choosing && lead.moving,
          refused: choosing ? lead.refused : null,
        }
      : undefined
  );

  // --- the hero: no conversation yet --------------------------------------------

  /** The project's suggestions its stages carried, read for the hero. */
  let suggestionsRead = $state<ProjectSuggestions | undefined>(undefined);
  /**
   * The hero's rows: the project's board suggestions, live (a new set the
   * hub tells replaces the read one); a setup's only while the board holds
   * no task.
   */
  const suggestions = $derived.by(() => {
    const set = tickersStore.suggestionsOf(projectId, suggestionsRead);
    return set && suggestionsShown(set, lead.taskCount)
      ? suggestionsAt(set, "board")
      : [];
  });
  $effect(() => {
    const pid = projectId;
    if (!(shown === null && pid && connectionStore.status === "connected")) {
      return;
    }
    untrack(() => {
      readStages(pid).then(
        (stagesRead) => {
          if (pid === projectId) {
            suggestionsRead = stagesRead.suggestions;
          }
        },
        () => undefined
      );
    });
  });
  /** A suggestion's sentence into the composer, the caret after it; nothing is sent. */
  function pick(text: string) {
    lead.draft.press(text, "board");
  }

  /** The first words are on their way: the conversation they start is being asked for. */
  let starting = $state(false);
  /** Why the last start was refused, said over the field. */
  let startError = $state("");
  /**
   * The first words go on the standing conversation from a summary (Ask
   * Caw found it cold or over its token cap), which the panel then shows;
   * refused, they stand back in the field with why over it.
   */
  async function goOn(text: string, extras: SendExtras) {
    starting = true;
    startError = "";
    try {
      await continueCaw(projectId, text, extras);
      sentWith();
      lead.draft.settle();
      // The conversation goes on as the same session: the panel shows the
      // project's, which its continuation becomes once it opens.
      chosen = null;
      fresh = false;
      continues = null;
    } catch (error) {
      startError = failureWords(error);
      lead.draft.restore(text, extras);
    } finally {
      starting = false;
    }
  }

  /**
   * The words that set the project up, sent through the hub as New project
   * sends them (CawLead `sendSetUp`): the panel draws the conversation from
   * the moment his view says the hub is starting it. Refused, they stand
   * back in the field; why is his view's `problem`, which goes with its
   * cause, or, where that says none, the refusal itself.
   */
  async function setItUp(text: string, extras: SendExtras) {
    starting = true;
    startError = "";
    chosen = null;
    fresh = false;
    try {
      await lead.sendSetUp(text, extras);
      sentWith();
      lead.draft.settle();
      left = null;
    } catch (error) {
      startError = lead.problem ? "" : failureWords(error);
    } finally {
      starting = false;
    }
  }

  // Why the last start was refused is about what it ran on: once that moves
  // (an agent signed in, another mode), it says nothing of the next one.
  let ranOn: string | undefined;
  $effect(() => {
    const now = lead.startsOn;
    if (ranOn !== undefined && ranOn !== now) {
      startError = "";
    }
    ranOn = now;
  });

  /** The first words start a conversation in the project, which the panel then shows. */
  async function start(text: string, extras: SendExtras) {
    if (continues) {
      await goOn(text, extras);
      return;
    }
    if (lead.setsUp) {
      await setItUp(text, extras);
      return;
    }
    starting = true;
    startError = "";
    let held: HeldSend[] = [];
    try {
      // Drawn at once: the conversation stands with the person's words in
      // it, him at work after them, while its session is asked for.
      const id = await startConversation(
        projectId,
        text,
        extras,
        lead.draft.keep,
        (drawn) => {
          // The words went from the field the person is in: the
          // conversation's own composer takes the caret as it stands, as
          // a session's keeps it after a send.
          const inField = Boolean(
            document.activeElement?.closest("[data-caw-panel]")
          );
          chosen = drawn;
          fresh = false;
          left = null;
          if (inField) {
            lead.draft.focusWanted = true;
          }
        },
        (withdrawn) => {
          held = withdrawn;
        }
      );
      // A suggestion pressed into the field went, as its words stood or
      // changed: it leaves the project's set; nothing waits on it.
      sentWith();
      lead.draft.settle();
      chosen = id;
      fresh = false;
      left = null;
    } catch (error) {
      // The hero again, the words back in the field and why over it: their
      // row in the conversation was taken back (conversation.ts), and a
      // session the start made before it failed is no conversation of his.
      chosen = null;
      fresh = true;
      // Every word written to it, the first and those held while it
      // started, back in the field in the order written, with what rode
      // them, ahead of anything written there since.
      const back = [text, ...held.map((one) => one.text)];
      const typed = lead.draft.text.trim();
      lead.draft.restore(
        [...back, ...(typed ? [typed] : [])].filter(Boolean).join("\n\n"),
        {
          attachments: [extras, ...held.map((one) => one.extras)].flatMap(
            (one) => one.attachments ?? []
          ),
          images: [extras, ...held.map((one) => one.extras)].flatMap(
            (one) => one.images ?? []
          ),
        }
      );
      // The hub's own reason, with its ways on, where it has one.
      await lead.read();
      startError = lead.problem ? "" : failureWords(error);
    } finally {
      starting = false;
    }
  }
  /** OpenCode's free model chosen: what the field holds starts on it, as Send sends it. */
  async function useFree() {
    await lead.chooseFree();
    if (lead.draft.hasContent && !lead.draft.uploading) {
      const { text, extras } = lead.draft.take();
      await start(text, extras);
    }
  }
  /**
   * A start of his conversation a reload carried (conversation.ts, spawn/parked
   * `recover`), once it has come to something: the conversation it started
   * on show, its first prompt sent from what the draft store kept; or the
   * hero, its words back in the field and why it did not start over them.
   * Said here, it is let go.
   */
  $effect(() => {
    const settled = cawStartsOf(projectId).filter(
      (one) => one.state !== "running"
    );
    untrack(() => {
      for (const one of settled) {
        if (one.state === "started" && one.target) {
          chosen = one.target;
          fresh = false;
          makeHis(projectId, one.target);
        } else {
          fresh = true;
          startError = conversationWords.reloadedStart;
          lead.draft.restore(one.draft.prompt, one.draft.extras);
        }
        dropStart(one.id);
      }
    });
  });

  /** The mode his conversation starts in; null on a harness with none. */
  const startsIn = $derived(lead.view?.modeInEffect.value ?? null);
  /** What his row sets of itself, and where the rest comes from (RunsAs). */
  const { from, tips } = $derived(runsFrom(lead.view));

  /** What the hero's composer stands over the pane's foot, in px, as it reports it (Composer `onfoot`); 0 until it has. */
  let composerFoot = $state(0);
  /**
   * The composer has a place of its own at the panel's foot and the hero's
   * room ends over it, so nothing in the hero stands behind it: no starter
   * card under the field, no card's words under a failed start's line. The
   * place is the composer as it stands now (its field grown round a pasted
   * link, the line over it saying why a start failed, its attachments), as
   * it reports it, and until it has (the server's paint, the frames before
   * it mounts) its panel at rest (`c-composer-panel`). The hero is no
   * transcript: its room follows the composer, and The Composer Layer
   * Rule's layers (the menus, the recall wheel) are in no report. With no
   * machine for a conversation, the line that says so stands there
   * instead.
   */
  const reserved = $derived(
    `calc(var(--float-foot) + ${composerFoot > 0 ? `${composerFoot}px` : "var(--composer-panel)"} + var(--spacing-items))`
  );
</script>

<!-- Assistant and Preview: the switch in whichever bar heads the panel,
     his on Assistant, the preview's own on Preview (`switchAt`). -->
{#snippet switcher()}
  <!-- Whole at every width: the bar's title gives way before its words. -->
  <div class="flex-none" data-slot="caw-tabs">
    <Tabs
      onValueChange={(next) => {
        lead.tab = next === "preview" ? "preview" : "assistant";
      }}
      size="compact"
      value={onPreview ? "preview" : "assistant"}
    >
      <TabsList aria-label={cawPanelWords.tabs}>
        <TabItem label={cawPanelWords.assistant} value="assistant" />
        <TabItem label={cawPanelWords.preview} value="preview" />
      </TabsList>
    </Tabs>
  </div>
{/snippet}

<!-- The panel's bar (DESIGN.md, The Title Bars Follow Liquid Glass Rule): no
     title, since his seat opened it by his name, and no ground; its actions
     float over the content in the top bar's glass, the session's in one
     group and the sheet's Close in one of its own after it (HIG, Toolbars:
     "Group navigation controls and critical actions like Done, Close, or Save
     in dedicated, familiar, and visually distinct sections"). What the head
     used to say goes: his status is his face in the seat, and off is the
     hero's line. The conversation or the hero runs to the panel's top and
     clears the bar at rest; scrolled, it blurs and fades under it. On
     Preview the pane's own bar is the panel's one bar. -->
<div
  class="relative flex h-full min-h-0 flex-auto flex-col head-fade-scope"
  data-caw-panel
  data-caw-tab={onPreview ? "preview" : "assistant"}
  style:--bar-room="var(--spacing-bar-float)"
>
  {#if !onPreview}
    <BarFloat tint="ground-here">
      {#snippet leading()}
        {#if shown === null && left !== null}
          <!-- The new conversation's way back: the one it took the place
               of, by its title, as it was. Its glass gives way before
               the trailing group's, its title cut at its end. -->
          <div class="flex min-w-0 [&>[data-slot=tools]]:min-w-0">
            <BarGlass form="group">
              <BarItem
                data-slot="back"
                form="title"
                label={commonWords.backTo(leftTitle)}
                onclick={backToLeft}
              >
                <IconChevronLeft aria-hidden="true" data-slot="bar-symbol" />
                <span
                  class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx type-label"
                  >{leftTitle}</span
                >
              </BarItem>
            </BarGlass>
          </div>
        {/if}
        {#if previewOpen && switchAt === "start"}
          <!-- Leading: where the preview's own bar holds a surface's switch
               (SideSurface, as a session's Plan | Preview), so it stays put
               as the tabs change. -->
          <div class="contents" data-slot="tools">{@render switcher()}</div>
        {/if}
      {/snippet}
      {#snippet trailing()}
        {#if shown}
          <BarGlass form="group">
            <BarItem
              aria-expanded={cardOpen}
              aria-haspopup="dialog"
              icon={IconListRows}
              label={transcriptWords.sessionDetails}
              onclick={cardPress}
              onpointerenter={(event) => {
                cardAnchor = event.currentTarget;
                cardRest(event);
              }}
              onpointerleave={cardLeave}
              bind:ref={cardAnchor}
            />
            <BarItem
              icon={IconPlus}
              label={conversationWords.newConversation}
              onclick={newConversation}
            />
            <BarItem
              href={rowHref(shown ?? "")}
              icon={IconMoveTab}
              label={conversationWords.openAsTab}
            />
          </BarGlass>
        {/if}
        {#if previewOpen && switchAt === "end"}
          <!-- At the bar's end, top right, as the preview's bar holds it
               before its Close. -->
          <div class="contents" data-slot="tools">{@render switcher()}</div>
        {/if}
        {#if sheet}
          <Drawer.Close />
        {:else}
          <!-- Docked beside the board: its own Close, as the sheet's, the
               focus back on his seat without the ring (CawFloat's Escape). -->
          <BarGlass form="group">
            <BarItem
              data-caw-close
              icon={IconClose}
              label={conversationWords.hidePanel}
              onclick={() => {
                lead.open = false;
                lead.anchor?.focus({ focusVisible: false });
              }}
            />
          </BarGlass>
        {/if}
      {/snippet}
    </BarFloat>
  {/if}
  <div
    data-slot="conversation-body"
    class="relative flex min-h-0 flex-auto flex-col"
  >
    {#if shown}
      <!-- The conversation stays laid out under Preview, so going back to it
           finds it as it was; only the tab on show takes the pointer. -->
      <div
        class={["flex min-h-0 flex-auto flex-col", onPreview && "invisible"]}
        inert={onPreview}
      >
        {#key shown}
          <!-- The conversation is the transcript being read over the page:
               focused, so its rows follow every message as it lands and it
               rides the tail (Transcript `focused`). -->
          <SessionPane
            active
            {asksElsewhere}
            browsing={null}
            browsingCwd=""
            browsingHarness={undefined}
            docked={{
              draft: lead.draft,
              headRoom: "var(--spacing-bar-float)",
              onsent: () => {
                sentWith();
                lead.wordsWent();
              },
            }}
            focused={!onPreview}
            afterRows={setup ? setupTail : atWorkTail}
            afterRowsAtWork={setup ? !handedOver(setup) : atWork}
            {unborn}
            viewId={shown}
            visible={!onPreview}
          />
        {/key}
      </div>
      {#if previewOpen}
        <div
          data-slot="preview"
          class={[
            "absolute inset-0 flex min-h-0 flex-col ground-here",
            !onPreview && "invisible",
          ]}
          inert={!onPreview}
        >
          <LateModule load={previewPaneModule}>
            {#snippet children({ default: PreviewPane })}
              <PreviewPane
                instanceId={shown}
                onScreen={onPreview}
                {sheet}
                {switcher}
                switcherAt={switchAt}
              />
            {/snippet}
          </LateModule>
        </div>
      {/if}
    {:else if !(fresh || boardStore.liveRead)}
      <!-- The fleet's first snapshot is not in: whether the project has a
           conversation is not known yet, so nothing claims it has none. -->
      <TranscriptWaiting />
    {:else}
      <!-- The hero's own block: what fades out in it (its foot fade, its
           composer's parts) plays only when it is put away by its own
           condition, never as the conversation takes its place, so two
           composers never stand at once in the panel (the docked panel drew
           "Message Caw…" over the conversation's composer while they faded). -->
      {#if !shown}
        <div
          data-slot="pane"
          class="@container relative flex min-h-0 min-w-0 flex-auto flex-col pb-(--reserved)"
          data-safe-bottom
          style:--composer-clearance="var(--spacing-groups)"
          style:--reserved={reserved}
        >
          <!-- The hero, on the composer's start edge (ConversationHero). -->
          <ConversationHero {off} onpick={pick} {projectName} {suggestions} />
          <FootFade />
          {#if lead.canTalk}
            <!-- No conversation lends this panel a composer yet: it draws its
               own, where a conversation's stands, over the pane, taking no
               press but the composer's own. -->
            <div
              data-slot="composer-dock"
              class="pointer-events-none absolute inset-0 z-1"
            >
              <RegionBoundary face="composer" part="composer">
                <Composer
                  fleet={composerFleet}
                  agentName="Caw"
                  draft={lead.draft}
                  lead={lead.view ? runsRow : undefined}
                  onfoot={(foot) => {
                    composerFoot = foot.stack;
                  }}
                  onstop={() => undefined}
                  onsubmit={(text, extras) => {
                    start(text, extras);
                  }}
                  paneVisible
                  sendError={startError || (lead.problem ?? "")}
                  sendErrorWays={startError || !lead.problemWay
                    ? undefined
                    : startWays}
                  sending={starting}
                />
              </RegionBoundary>
            </div>
          {:else if lead.project}
            <!-- No composer: no conversation can start to read it. What is
               true, and the one thing that changes it, the machines, where
               the composer stands when there is one. -->
            <div
              class="absolute inset-x-0 bottom-off-bottom z-(--layer-dock) mx-auto w-composer-w"
              data-safe-bottom
              in:crossIn
            >
              <Alert role="status" surface="card">
                <AlertDescription>{CAW_NO_MACHINE}</AlertDescription>
                <AlertAction>
                  <Button
                    label="Check machines"
                    onclick={(event) =>
                      barGlass.show("machines", event.currentTarget)}
                    size="sm"
                    variant="neutral"
                  />
                </AlertAction>
              </Alert>
            </div>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</div>

{#snippet startWays()}
  <StartWays {lead} onfree={useFree} />
{/snippet}

{#snippet runsRow()}
  <!-- What his conversation starts as, each its own picker, until it has
       started: his settings' row (RunsAs), but for the account. -->
  <RunsAs
    account={null}
    {from}
    harness={lead.harness}
    id="caw-starts-as"
    installed={installedOn(lead.startsOnMachine)}
    machineId={lead.startsOnMachine?.machineId ?? ""}
    machineName={lead.startsOnMachine
      ? machineLabel(lead.startsOnMachine.hostname)
      : ""}
    mode={startsIn}
    model={lead.model}
    onchange={({ harness, mode, model }) =>
      detach(
        lead.configure({
          ...(harness ? { harness } : {}),
          ...(mode ? { mode } : {}),
          ...(model === undefined ? {} : { model }),
        }),
        "set what Caw starts as"
      )}
    readonly={connectionStore.hub === "unreachable"}
    {tips}
    withAccount={false}
  />
{/snippet}

{#snippet atWorkTail()}
  {#if atWork}
    <!-- He folds shut as he goes (`Unfold`, out only): at the
         end, the reply that streamed in above him glides down into his
         place as the browser keeps the view at the end, instead of every
         row dropping his 120px in one frame. He arrives with the sent
         message, in the same frame the pin lifts the rows for it. The box
         is its own formatting context (`flow-root`), so his top margin is
         inside the height the fold closes, at rest as in flight. -->
    <Unfold comesIn={false}
      ><div class="flow-root">
        <CawAtWork
          {doing}
          label={conversationWords.atWork}
          status={heldOnYou ? "needs-you" : "working"}
        />
      </div></Unfold
    >
  {/if}
{/snippet}

{#snippet setupTail()}
  {#if setup}
    <SetupWell
      onreview={() => detach(lead.reviewDraft(), "review the draft")}
      progress={setup}
      status={lead.status}
    />
  {/if}
{/snippet}

{#if shown}
  <Popover.Root
    onOpenChange={(next) => {
      if (!next) {
        cardClose();
      }
    }}
    open={cardOpen}
  >
    <!-- Kept built while shut (`forceMount`), as the tab strip's card is
         (PaneTabs): its pickers are built once, not on every open. -->
    <Popover.Content
      data-caw-lead-card
      forceMount
      align="start"
      aria-label="Caw’s session"
      class="w-lead-w"
      height="room"
      overflow="clip"
      pad="none"
      style=" --pop-max-h: var(--spacing-project-conversation-pop-max-h)"
      collisionPadding={12}
      customAnchor={cardAnchor}
      onfocusin={() => {
        clearTimeout(cardTimer);
        cardPinned = true;
      }}
      onOpenAutoFocus={(event) => {
        if (!cardPinned) {
          event.preventDefault();
        }
      }}
      onpointerdowncapture={() => {
        clearTimeout(cardTimer);
        cardPinned = true;
      }}
      onpointerenter={() => clearTimeout(cardTimer)}
      onpointerleave={cardLeave}
      side="bottom"
      sideOffset={4}
      trapFocus={cardPinned}
    >
      <SessionDetails
        dir={1}
        href={rowHref(shown)}
        {kept}
        onclose={cardClose}
        open={cardOpen}
        sessionId={shown}
        title="Caw in {projectName}"
      />
    </Popover.Content>
  </Popover.Root>
{/if}
