/**
 * A project's Caw, as one page holds him: whether the project's events
 * reach a conversation, his harness and model, the conversation his panel
 * shows and whether one can start, from what the dashboard holds (the
 * project's row, its sessions and the machines), and what his face and the
 * head's line say now, derived from live sources only (PRODUCT.md, Derived
 * liveness). The hub's view (`GET …/caw`) is read for what only it
 * carries: what the conversation started that still runs, its spend.
 *
 * The conversation is the one the project's row names, as the hub names it
 * ({@link CawLead.conversation}): what the panel hosts. Its own
 * status is his (fable-lead-switch.md §3, design §2 States):
 * - `reconnecting` while the hub is unreachable, `loading` while another
 *   project's board is on its way past its grace;
 * - `loading` until the project's row is read (shown past its grace);
 * - `needs-you` while something of the conversation waits on you (core
 *   `shownNeedingYou`): an ask parked, a card or canvas in Needs you, his
 *   or a delegate's under him;
 * - `working` while it is in a turn;
 * - `sleeping` otherwise while events are off: only your words wake him;
 * - `trying` while an attempt at a task runs again after a failed one;
 * - `done` for two breaths after a task lands in a done stage;
 * - `idle` when nothing is due (no task to do, under way or waiting);
 * - else `ready`.
 *
 * Past the project's spend cap the head's line says so whenever Caw has
 * nothing more pressing to say ("Budget reached · resets in 4h"), and his
 * panel says it too (project-caps.ts in the hub).
 */

import type { ProjectCap } from "@cawco/core/areas";
import type { ArtifactNeed } from "@cawco/core/artifact-needs";
import { bringIntoView } from "@cawco/core/bring-into-view";
import { detach } from "@cawco/core/detach";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { OfferedMode } from "@cawco/core/harness/modes";
import { machineLabel } from "@cawco/core/machine-names";
import {
  CAW_NO_MACHINE,
  type CawInitiated,
  type CawStatus,
  type ProjectConversationView,
} from "@cawco/core/project-conversation";
import type { SuggestionPlace } from "@cawco/core/project-suggestions";
import { setupWords } from "@cawco/core/words/onboarding";
import { conversationWords } from "@cawco/core/words/project-conversation";
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
import { failureWords } from "#lib/platform/hub-read.js";
import { browser } from "$app/env";
import { dur } from "../../platform/motion/curves.svelte";
import { raisesKeyboard } from "../../platform/raises-keyboard";
import { store, stored } from "../../platform/storage";
import { startFixWay } from "../harness-offer.svelte";
import { connectionStore } from "../hub/socket.svelte";
import type { BoardRow } from "../links";
import { minimizedCards } from "../minimized-cards.svelte";
import type { TaskSummary } from "../project-tasks";
import type { ProjectRow } from "../projects";
import { QUESTION_KEYS } from "../question";
import type { SendExtras } from "../send-store";
import { accountsStore } from "../stores/accounts.svelte";
import { asksStore } from "../stores/asks.svelte";
import { boardStore } from "../stores/board.svelte";
import { clockStore } from "../stores/clock.svelte";
import { needsStore } from "../stores/needs.svelte";
import { cawOf, configureCaw, projectsStore } from "../stores/projects.svelte";
import type { BlockedRequest } from "../stores/sessions.svelte";
import { isRetry } from "../tasks/retry";
import { ComposerDraft } from "../transcript/composer-draft.svelte";
import { focusIsLoose } from "../transcript/composer-stack.svelte";
import { resetLabel } from "../usage";
import { cawStartsOf, readCawAsk, setUpCaw } from "./conversation";

/** Caw's sentence, by what the conversation is doing. */
const said = conversationWords.status;

/** Where a project's panel being open or put away is kept, in this browser. */
const openKey = (projectId: string): string => `cawco.caw.open.${projectId}`;

/**
 * A project's page to open on Caw's panel when it is next drawn here: New
 * project lands on it with his panel open on the conversation setting it up.
 */
export const openOnArrival = (projectId: string): void => {
  store("local", openKey(projectId), "1");
};

/** `--duration-breath` in ms, read from the root. */
function breathMs(): number {
  return dur("--duration-loop") * 2;
}

/** What a seat of Caw's reads of him (CawSeat): where he stands and what he says. */
export type SeatedLead = Pick<
  CawLead,
  | "anchor"
  | "holds"
  | "inPanel"
  | "open"
  | "seat"
  | "sentence"
  | "shown"
  | "status"
>;

/**
 * What the page holds for its Caw: the project's id and row (its load's,
 * then the dashboard's live one), whether a machine was online as it loaded,
 * its tasks, and whether it is on its way to another project past the wait's
 * grace (Caw stands in for it: design §2, Loading).
 */
export interface CawPage {
  id: () => string;
  machinesOnline: () => boolean;
  project: () => ProjectRow | null;
  reading: () => boolean;
  tasks: () => TaskSummary[];
}

export class CawLead {
  /**
   * The hub's view, once read: what only it carries is read from it (what
   * the conversation started that still runs, its spend).
   */
  view = $state<ProjectConversationView | null>(null);
  /** The last read or change the hub refused, in its words. */
  refused = $state<string | null>(null);
  /**
   * The place of the switch last flipped (CawLeadSwitch `flipCaw`, stop-work
   * `cawOffAt` or `cawSeatAt`): what the hub says of the flip, a refusal, is
   * said there alone. Null before any flip: a refusal of the page's own
   * read is said in his settings, as it always was.
   */
  flippedAt = $state<string | null>(null);
  /** A switch or harness change is on its way to the hub. */
  moving = $state(false);
  /** The task that just landed, held for two breaths. */
  landed = $state<string | null>(null);
  /**
   * The project's row has not come within --duration-loop: only then does
   * Caw stand in for the wait (The Real Wait Rule); a row that comes sooner
   * shows nothing of its own.
   */
  waited = $state(false);
  /**
   * His panel stands beside the page (CawFloat), the page yielding it its
   * room. One panel whichever seat opened it: the head's at 48, or the 80
   * he stands at over an empty board or an empty Decisions tab. `anchor` is
   * the seat on screen now: focus goes back to it as the panel is put away.
   * Open or put away by the person is kept per project, so the
   * conversation is where they left it when they come back (caw-assistant
   * design, "Open/closed is remembered per project"); a project they never
   * opened or put it away on opens it while its board is empty
   * ({@link arrive}).
   */
  #open = $state(false);
  get open(): boolean {
    return this.#open;
  }
  set open(next: boolean) {
    this.#open = next;
    this.#pressed = next;
    if (!next) {
      this.#newWork = false;
    }
    const id = this.#projectId();
    if (id) {
      store("local", openKey(id), next ? "1" : "0");
    }
  }
  /** The person opened the panel, or went to his question in it, and has not landed yet: the page opens it by itself too ({@link arrive}). */
  #pressed: boolean;
  /**
   * The seats standing now, oldest first ({@link seat}). Two stand at once
   * while one comes and the other goes (the head's slides out over
   * --duration-slow as the 80 over the board lands), and an outro the page
   * calls back resumes its seat as it stood, without standing it again:
   * one slot that each seat wrote as it stood and cleared as it went was
   * left empty under the head's seat, its panel never drawn at a desk
   * (cockpit-eb72ec86, 0.1.12-nightly.6688). A set, whose delete takes out
   * the one seat: a teardown reads state as it stood before the update that
   * tears it down, so a list written back from there lost the seat that had
   * just come.
   */
  readonly #seats = new SvelteSet<HTMLElement>();
  /** The seat on screen, the newest still standing: focus goes back to it as his panel is put away; null while none stands. */
  get anchor(): HTMLElement | null {
    return [...this.#seats].at(-1) ?? null;
  }
  /** A seat stands (CawSeat): it anchors his panel until it goes, and the answer is its going. */
  seat(node: HTMLElement): () => void {
    // Written from the seat's attachment, which must not rerun on it.
    untrack(() => {
      this.#seats.add(node);
    });
    return () => {
      this.#seats.delete(node);
    };
  }
  /**
   * His panel's tab (decision page `onboarding-design`, card
   * `artifact-open`): his conversation, or what it shows (a preview, a
   * canvas, a component, a page), which widens the panel as it opens
   * (ProjectConversation's Assistant and Preview; the page's grid reads it).
   */
  tab = $state<"assistant" | "preview">("assistant");
  /**
   * The page's one live Caw stands in his panel's setup element
   * (SetupWell) while he drafts a project's setup: the seat over the board
   * or in the head stands empty meanwhile.
   */
  inPanel = $state(false);
  /**
   * What his panel is asked to show, which it takes and clears
   * (ProjectConversation): his conversation as it stands (Ask Caw, the
   * conversation warm and under its token cap), or the hero, its composer
   * taking the caret: a new conversation (the views bar's "+", none
   * standing), or one whose words go on the standing one from a summary
   * (`continues`, Ask Caw with it cold or over its cap; hub caw-ask.ts).
   */
  wants = $state<
    | { show: "conversation" }
    | { show: "fresh"; continues: string | null }
    | null
  >(null);
  /** Your half-written words to him, in his panel's composer, kept while it is put away. */
  readonly draft = new ComposerDraft();
  #landedTimer: ReturnType<typeof setTimeout> | undefined;

  readonly #projectId: () => string;
  readonly #row: () => ProjectRow | null;
  readonly #loadedOnline: () => boolean;
  readonly #tasks: () => TaskSummary[];
  readonly #reading: () => boolean;
  /** The project this Caw is now ({@link follow}). */
  #for: string | null = null;
  /** The project whose arrival opened or kept his panel ({@link arrive}). */
  #arrivedFor: string | null = null;

  constructor(page: CawPage) {
    this.#pressed = false;
    this.#projectId = page.id;
    this.#row = page.project;
    this.#loadedOnline = page.machinesOnline;
    this.#tasks = page.tasks;
    this.#reading = page.reading;
    // The wait is the seat's, from the moment it stands: a page still
    // connecting has not read the projects, and the seat must not stand
    // empty past the grace while it does (design §2, Loading). A server
    // render has no wait to stand in for.
    if (!browser) {
      return;
    }
    setTimeout(() => {
      if (this.project === null) {
        this.waited = true;
      }
    }, dur("--duration-loop"));
  }

  /**
   * Words placed for him (Change how it runs) in his panel's composer and
   * the panel open, the caret after them: nothing is sent (DESIGN.md, Empty
   * states). Words already there keep their place, these under them, so a
   * press never takes what was typed.
   */
  ask(text: string): void {
    const typed = this.draft.text.trimEnd();
    if (!typed) {
      this.draft.ask(text);
    } else if (!typed.endsWith(text)) {
      this.draft.text = `${typed}\n${text}`;
    }
    this.#compose();
  }

  /** His panel open on his conversation, the caret in its composer. */
  #compose(): void {
    this.draft.focusWanted = true;
    this.tab = "assistant";
    detach(this.#bring(), "open Caw's panel");
  }

  /** Set it up with Caw was pressed: the next words that start him set the project up. */
  #setUpAsked = $state(false);
  /** The project's first words as his composer was given them ({@link #hold}). */
  #heldWords: string | null = null;
  /** The words that set the project up are on their way ({@link sendSetUp}). */
  settingUp = $state(false);

  /**
   * The words that start his conversation set the project up (hub caw.ts
   * `setup`): the project still holds the ones it was made with, or Set it
   * up with Caw was pressed.
   */
  readonly setsUp = $derived.by(
    () =>
      this.conversation === null &&
      (this.#setUpAsked || (this.view?.firstWords ?? null) !== null)
  );

  /**
   * Set it up with Caw, and Finish setting it up: his panel's composer,
   * holding what the person has written there, else the words the project
   * was made with where they never reached him, else words that ask for it.
   * Theirs to edit; Send sets the project up ({@link sendSetUp}).
   */
  setUp(): void {
    this.#setUpAsked = true;
    if (!this.draft.hasContent) {
      this.draft.ask(this.view?.firstWords ?? setupWords.askSetupWords);
    }
    this.#compose();
  }

  /**
   * Sends the words that set the project up. Refused, they stand back in
   * his composer, ahead of anything written there since, before his view is
   * read again (its copy of them fills an empty field, {@link #hold}), and
   * the hub's refusal is thrown.
   */
  async sendSetUp(text: string, extras: SendExtras): Promise<void> {
    const id = this.#projectId();
    this.settingUp = true;
    try {
      await setUpCaw(id, text, extras);
      this.#setUpAsked = false;
      this.#heldWords = null;
    } catch (error) {
      const typed = this.draft.text.trim();
      this.draft.restore(typed ? `${text}\n\n${typed}` : text, extras);
      throw error;
    } finally {
      this.settingUp = false;
      await this.read();
    }
  }

  /** The person chose OpenCode's free model: the project's harness and model from here on. Throws the hub's refusal. */
  async chooseFree(): Promise<void> {
    const free = this.view?.freeWay;
    if (free) {
      this.view = await configureCaw(this.#projectId(), free);
    }
  }

  /**
   * {@link chooseFree} from the page, his panel put away: the words that set
   * the project up start on it at once; any others stand in his composer,
   * brought up, for the person to send.
   */
  async startFree(): Promise<void> {
    await this.chooseFree();
    const words = this.view?.firstWords;
    if (
      this.draft.uploading ||
      !(this.setsUp && (words || this.draft.hasContent))
    ) {
      this.#compose();
      return;
    }
    const { text, extras } = this.draft.hasContent
      ? this.draft.take()
      : { text: words ?? "", extras: {} };
    try {
      await this.sendSetUp(text, extras);
    } catch {
      // Refused: his view says why, where this press stood.
    }
  }

  /**
   * The first words the hub still holds, in his composer while it is empty
   * and no start is carrying them: a start refused gives them back, on this
   * page, after a reload and on another device alike. Once each: a field the
   * person emptied stays empty. Gone from the hub (sent from another page),
   * they leave a field that holds them alone.
   */
  #hold(view: ProjectConversationView): void {
    const words = view.firstWords;
    if (words === null) {
      if (this.#heldWords !== null && this.draft.text === this.#heldWords) {
        this.draft.text = "";
      }
      this.#heldWords = null;
      return;
    }
    if (
      this.settingUp ||
      view.starting ||
      this.draft.hasContent ||
      this.#heldWords === words
    ) {
      return;
    }
    this.draft.text = words;
    this.#heldWords = words;
  }

  /**
   * A message went from his composer into the conversation he already has:
   * the first words, which stood in that field, wait no more.
   */
  wordsWent(): void {
    if ((this.view?.firstWords ?? null) !== null) {
      detach(
        this.configure({ firstWords: null }),
        "let the project's first words go"
      );
    }
  }

  /**
   * Ask Caw, everywhere it is offered (the head's, the set-up bar's,
   * Routines', a suggestion pressed): the hub's one decision (caw-ask.ts)
   * says where the words go, his conversation while warm and under its
   * token cap, else on it from a summary, else a new one, and his panel
   * opens there ({@link landInPanel}: on his conversation, on his question
   * while he asks one; on a new conversation's hero, its composer). Words
   * asked with it go in the composer, unsent: a suggestion's (its `place`
   * named), whose send takes it out of the project's set, or the page's
   * own.
   */
  async askCaw(words?: {
    place?: SuggestionPlace;
    text: string;
  }): Promise<void> {
    const id = this.#projectId();
    let decided: Awaited<ReturnType<typeof readCawAsk>> | null = null;
    try {
      decided = await readCawAsk(id);
    } catch (error) {
      this.refused = failureWords(error);
    }
    if (id !== this.#projectId()) {
      return;
    }
    if (decided?.opens === "conversation") {
      this.wants = { show: "conversation" };
    } else if (decided) {
      this.wants = {
        show: "fresh",
        continues: decided.opens === "summary" ? decided.instanceId : null,
      };
      if (!this.#open) {
        this.#newWork = true;
      }
    }
    if (words?.place) {
      this.draft.press(words.text, words.place);
    } else if (words) {
      this.draft.ask(words.text);
    }
    this.tab = "assistant";
    this.draft.focusWanted = true;
    await this.#bring();
  }

  /**
   * His open questions, brought to the person (the draft bar's Answer
   * Caw): his panel open on his conversation, landing on the first one
   * ({@link landInPanel}), whether the panel was open already or opens with it.
   */
  async answerAsks(): Promise<void> {
    this.tab = "assistant";
    await this.#bring();
  }

  /**
   * New work asked for while the panel was put away (Ask Caw, the views
   * bar's "+"): the panel that opens for it lands on the hero's composer,
   * not on a question of the conversation it leaves.
   */
  #newWork = false;
  /** Whether new work opened the panel, said once: the landing it asked for is had. */
  #tookNewWork(): boolean {
    const was = this.#newWork;
    this.#newWork = false;
    return was;
  }

  /**
   * His panel open, by any way the person asks for it. Opening, the panel
   * lands where its drawing says ({@link landInPanel}); already open, it lands
   * again here.
   */
  async #bring(): Promise<void> {
    if (this.#open) {
      this.#pressed = true;
      await this.landInPanel(false);
      return;
    }
    this.open = true;
  }

  /**
   * Where the person lands as his panel is drawn (CawFloat, every way it
   * opens: his seat, a suggestion, Ask Caw, a page arriving
   * on it). While he is asking something, on that question: Assistant in
   * front, every question of his minimized there standing up again, and
   * the keys in the first one's options, so a digit answers it (the
   * board's own questions while it draws them, `setup-asks`), where the
   * person's own act brought them: a panel the page opened by itself takes
   * no keys. Otherwise,
   * and on new work, the caret in his composer where `caret` says a
   * keyboard is at hand; words a suggestion put there stay in it either way.
   */
  async landInPanel(caret: boolean): Promise<void> {
    const came = this.#pressed;
    this.#pressed = false;
    if (this.#tookNewWork() || this.asks.length === 0) {
      if (caret) {
        this.draft.focusWanted = true;
      }
      return;
    }
    this.tab = "assistant";
    this.draft.focusWanted = false;
    minimizedCards.raise(...this.asks.map((one) => one.request.requestId));
    // The card stands up over his composer before the keys can go to it. They
    // go from what the person pressed, never from what they write in or went
    // to since.
    const held = document.activeElement;
    if (!came || raisesKeyboard(held)) {
      return;
    }
    for (let tries = 0; tries < 90; tries += 1) {
      await new Promise((done) => requestAnimationFrame(done));
      const now = document.activeElement;
      if (now !== held && !focusIsLoose(now)) {
        return;
      }
      const option = document.querySelector<HTMLElement>(
        `:is([data-caw-panel], [data-slot="setup-asks"]) :is(${QUESTION_KEYS})`
      );
      // A card still folding back up is inert: the focus takes only once
      // it stands.
      option?.focus();
      if (option && document.activeElement === option) {
        return;
      }
    }
  }

  /**
   * The draft on the board, from his setup element (Review the draft): on a
   * phone his sheet goes down, since it stands over the board; then the
   * keys go to the draft bar's act (Set up, or Answer Caw), in view.
   */
  async reviewDraft(): Promise<void> {
    if (matchMedia(PHONE_QUERY).matches) {
      this.open = false;
    }
    await new Promise((done) => requestAnimationFrame(done));
    const act = document.querySelector<HTMLElement>(
      '[data-slot="draft-bar"] button'
    );
    const bar = act?.closest<HTMLElement>('[data-slot="draft-bar"]');
    if (bar) {
      bringIntoView(bar);
    }
    // Seen to move: the ring stands on it whatever the pointer did (a
    // press that only moved focus showed nothing, cold review a89636bb).
    act?.focus({ preventScroll: true, focusVisible: true });
  }

  /**
   * New work, told to him: his panel on a new conversation, the caret in
   * its composer (the views bar's "+"). What he does with it (files tasks,
   * starts a session, asks back) is his.
   */
  newConversation(): void {
    this.wants = { show: "fresh", continues: null };
    this.draft.focusWanted = true;
    if (!this.#open) {
      this.#newWork = true;
    }
    this.open = true;
  }

  /**
   * Another project's Caw is not this one's: his view goes, and his panel
   * and your words to the last project's Caw with it.
   */
  #follow(id: string): void {
    if (this.#for === id) {
      return;
    }
    if (this.#for !== null) {
      this.#open = false;
      this.draft.text = "";
    }
    this.#setUpAsked = false;
    this.#heldWords = null;
    this.view = null;
    this.#for = id;
  }

  /**
   * The page has read the project's board and its row: his panel opens as
   * the person last left it here, else while the board is empty and he can
   * take words (a project just made opens on him). Once per project.
   * Arriving on a page his sheet would stand over (a decision page on a
   * phone, `covered`), it stays put away, as if put away by hand: his
   * conversation keeps its place and his seat brings it back.
   */
  arrive(emptyBoard: boolean, covered: boolean): void {
    const id = this.#projectId();
    if (!id || this.#arrivedFor === id || !this.project) {
      return;
    }
    this.#follow(id);
    this.#arrivedFor = id;
    const kept = stored("local", openKey(id));
    this.#open = !covered && (kept === null ? emptyBoard : kept === "1");
  }

  /** Reads his view; the page calls it on arrival and after a reconnect. */
  async read(): Promise<void> {
    const id = this.#projectId();
    this.#follow(id);
    try {
      const view = await cawOf(id);
      if (id === this.#projectId()) {
        this.view = view;
        this.refused = null;
        this.#hold(view);
      }
    } catch (error) {
      this.refused = failureWords(error);
    }
  }

  /**
   * The project as the hub lists it, the page's (its load's read, then the
   * dashboard's own row): its switch, harness and model, kept current by
   * `projects.changed` (caw.ts `configure`) and by a change's own answer
   * (client `configureCaw`).
   */
  readonly project = $derived.by(() => this.#row());
  /** Whether the project's events reach a conversation; null until the project is read. */
  readonly on = $derived(this.project ? this.project.eventsOn : null);
  /** What he runs on, the project's settings or, with none, what can run (the hub's view; the row until it is read), and his model (null: the harness's default). */
  readonly harness = $derived(
    this.view?.harness ?? this.project?.cawHarness ?? null
  );
  readonly model = $derived(
    this.view ? this.view.model : (this.project?.cawModel ?? null)
  );
  /**
   * The conversation his panel shows: the project's conversation, the one
   * its row names (`conversationInstanceId`), as the hub names it (caw.ts
   * `setConversation`: a start of the hub's own, or one his panel or Ask Caw
   * started, conversation.ts `makeHis`) and every surface reads it
   * (isProjectConversation: the one his events reach, his asks named
   * Caw). A session merely in the project (a New Session start there, a
   * session the hub is deleting) is not his. Null while it names none, or
   * names one the board no longer lists.
   */
  readonly conversation = $derived.by((): BoardRow | null => {
    const named = this.project?.conversationInstanceId;
    return named
      ? (boardStore.listedInstances.find((row) => row.id === named) ?? null)
      : null;
  });
  /** Its session's id; null for none. */
  readonly conversationId = $derived(this.conversation?.id ?? null);
  /**
   * A machine is online for him to start on: the dashboard's machines once
   * the socket's first snapshot is in, the page load's read until then.
   */
  readonly #machinesOnline = $derived.by(() =>
    boardStore.liveRead
      ? boardStore.onlineMachines.length > 0
      : this.#loadedOnline()
  );
  /**
   * The session a start of his conversation is making, while that start
   * runs; null while none does. His panel draws it as his conversation from
   * the first moment, in the conversation's own transcript (no view of its
   * own: the person's words and his work stand there as any session's do),
   * and holds its transcript's reads until the start has named it (SessionPane
   * `unborn`). The start is one of:
   * - his panel's or Ask Caw's, parked in this tab and running
   *   (conversation.ts `startConversation`, spawn/parked): its spawn has not
   *   answered (the person's words already drawn in it), or a reload is
   *   finding its session on the board to send them;
   * - the hub's (caw.ts `conversationFor`, a project just made), as his view
   *   names it, until the project names it its conversation: the hub sends
   *   it its first words and names it in one step (caw.ts
   *   `startConversation`), so a named one holds them as a send waiting.
   *   The page reads his view again as the project's row changes while it
   *   starts (ProjectPage), so one that fails, with its `problem`, ends too.
   */
  readonly startingId = $derived.by((): string | null => {
    const mine = cawStartsOf(this.#projectId()).find(
      (one) => one.state === "running"
    );
    const ask = mine?.asks[0]?.instanceId;
    if (ask) {
      return ask;
    }
    const { view } = this;
    const hub =
      view?.starting === true && view.problem === null ? view.startingId : null;
    return hub && this.project?.conversationInstanceId !== hub ? hub : null;
  });
  /** Why he cannot start now, or why his last start failed (his view's `problem`), in a sentence; null when he can. */
  readonly problem = $derived(
    this.#machinesOnline ? (this.view?.problem ?? null) : CAW_NO_MACHINE
  );
  /** The machine his next start goes to, as the hub says it. */
  readonly startsOnMachine = $derived(
    boardStore.machines.find(
      (one) => one.machineId === this.view?.startsOnMachine
    ) ?? null
  );
  /**
   * What a start of his turns on, as this page holds it: the machines and
   * what each says of its agents, the accounts' sign-ins, and his own
   * harness, model and mode. When it moves, why he could not start is asked
   * again (ProjectPage).
   */
  readonly startsOn = $derived.by(() =>
    JSON.stringify([
      boardStore.machines.map((one) => [
        one.machineId,
        one.status,
        one.harnesses?.map((report) => [
          report.harness,
          report.installed,
          report.auth,
        ]),
      ]),
      accountsStore.accounts?.signins,
      accountsStore.accounts?.catalogs.map((one) => one.accountId),
      this.harness,
      this.model,
      this.view?.modeInEffect.value,
    ])
  );
  /** Where {@link problem} is put right, as New Session links it; null where no page of CawCo does. */
  readonly problemWay = $derived.by(() => {
    const { harness, view } = this;
    return this.problem !== null &&
      this.problem === view?.problem &&
      view.problemFix &&
      harness
      ? startFixWay(
          view.problemFix,
          harness,
          this.startsOnMachine
            ? machineLabel(this.startsOnMachine.hostname)
            : ""
        )
      : null;
  });
  /** You can talk to him, on or off: the project is read and a machine is online for him to start on. */
  readonly canTalk = $derived(this.project !== null && this.#machinesOnline);

  /** Caw is drawn: the project is read, the read outlasted its grace, or the hub is away. */
  readonly shown = $derived.by(
    () =>
      this.project !== null ||
      this.waited ||
      this.#reading() ||
      connectionStore.hub === "unreachable"
  );

  /** Turns the project's events on or off, or moves them to another harness, model or mode. */
  async configure(change: {
    firstWords?: null;
    harness?: HarnessKind;
    /** Turning events off with what the conversation started still running: the ids that stop; the rest finish. */
    initiated?: CawInitiated;
    mode?: OfferedMode;
    model?: string | null;
    on?: boolean;
  }) {
    this.moving = true;
    try {
      this.view = await configureCaw(this.#projectId(), change);
      this.refused = null;
    } catch (error) {
      this.refused = failureWords(error);
    } finally {
      this.moving = false;
    }
  }

  /** A task moved into a done stage: `done` and its words, for two breaths. */
  land(taskId: string): void {
    clearTimeout(this.#landedTimer);
    this.landed = taskId;
    this.#landedTimer = setTimeout(() => {
      this.landed = null;
    }, 2 * breathMs());
  }

  /** What the conversation has asked, oldest first: its parked asks. */
  readonly asks = $derived.by((): BlockedRequest[] => {
    const id = this.conversationId;
    return id ? asksStore.blocked.filter((row) => row.instanceId === id) : [];
  });

  /**
   * His cards and canvases in Needs you (a decision page with a card not
   * picked, a canvas to judge, a pin asking), oldest first.
   */
  readonly cards = $derived.by((): ArtifactNeed[] => {
    const id = this.conversationId;
    return id
      ? needsStore.artifactNeedsOpen.filter((need) => need.instanceId === id)
      : [];
  });

  /** How many tasks the board holds: a setup's suggestions show only while none. */
  readonly taskCount = $derived.by(() => this.#tasks().length);

  /** The attempt running again after a failed one, if any. */
  readonly retrying = $derived.by(() => this.#tasks().find(isRetry) ?? null);

  readonly status = $derived.by((): CawStatus => {
    // A wait stands over whatever he was: the hub away, or another
    // project's board on its way.
    if (connectionStore.hub === "unreachable") {
      return "reconnecting";
    }
    if (this.#reading()) {
      return "loading";
    }
    if (!this.project) {
      return "loading";
    }
    // Something of his conversation waits on you (core `shownNeedingYou`):
    // an ask, or a card or canvas in Needs you, his or a delegate's. His
    // row's mark and his tab's glyph read the same.
    const id = this.conversationId;
    if (id && asksStore.activityOf(id) === "blocked") {
      return "needs-you";
    }
    // The conversation's own turn: an attempt it parents running is not Caw
    // working. Off, it still answers your words, and works while it does.
    if (id && asksStore.busyOf(id)) {
      return "working";
    }
    if (!this.project.eventsOn) {
      return "sleeping";
    }
    if (this.retrying) {
      return "trying";
    }
    if (this.landed) {
      return "done";
    }
    const due = this.#tasks().some(
      (task) =>
        task.kind === "todo" ||
        task.kind === "active" ||
        task.kind === "waiting"
    );
    return due ? "ready" : "idle";
  });

  /** The project's spend cap while it holds the project back. */
  readonly cap = $derived.by((): ProjectCap | null =>
    projectsStore.capHolding(this.#projectId())
  );

  /** The cap's line: reached, and when the next period starts it clear. */
  readonly capLine = $derived.by((): string | null =>
    this.cap
      ? `Budget reached, resets ${resetLabel(new Date(this.cap.resetsAt).toISOString(), clockStore.now)}`
      : null
  );

  /** What Caw is doing, in a few words; null when he is at rest. */
  readonly #said = $derived.by((): string | null => {
    switch (this.status) {
      case "reconnecting":
        return "Reconnecting";
      // The board's words while the board is unread, and only then: a seat
      // waiting on his own view says nothing over a board already drawn.
      case "loading":
        return this.#reading() ? "Reading the board…" : null;
      case "needs-you":
        // Its asks are Approve cards; its cards say what they ask of you;
        // a delegate's ask for you stands in his conversation too.
        return (
          this.asks[0]?.request.presentation.summary ||
          this.cards[0]?.ask ||
          (this.conversationId &&
            asksStore.asksUnder(this.conversationId)[0]?.request.presentation
              .summary) ||
          "Caw asks you something"
        );
      case "working": {
        const id = this.conversationId;
        const tool = id ? asksStore.currentToolOf(id) : null;
        return tool
          ? [tool.name, tool.glance].filter(Boolean).join(": ")
          : said.working;
      }
      case "trying":
        return `Retrying ${this.retrying?.id}`;
      case "done":
        return `${this.landed} landed`;
      case "ready":
      case "idle":
      case "sleeping":
      case "compacted":
        return null;
    }
  });

  /** The panel's first line: what Caw is, in a sentence. */
  readonly sentence = $derived.by((): string => {
    switch (this.status) {
      case "sleeping": {
        // What the conversation started and you let finish, still running.
        const finishing = this.view?.running.length ?? 0;
        return finishing > 0 ? said.offFinishing(finishing) : said.off;
      }
      case "working":
      case "trying":
        return this.#said ?? said.working;
      case "needs-you":
        return said.waiting;
      case "done":
        return said.landed(this.landed ?? "");
      case "loading":
        return said.reading;
      case "reconnecting":
        return said.reconnecting;
      case "idle":
        return said.idle;
      case "ready":
      case "compacted":
        return said.ready;
    }
  });

  /** Caw holds his still: idle, and the done hold. */
  readonly holds = $derived(this.status === "idle" || this.status === "done");
}
