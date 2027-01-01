/**
 * A group's one composer, and the conversations that lend it their
 * sessions.
 *
 * The composer is not part of a pane: on every device, a tab switch or a
 * swipe changes the transcript, and the box being typed in stays exactly
 * where it is, focus and keyboard with it. So a pane draws no composer; it
 * publishes what its composer would have been given — its draft, its send,
 * its parked ask, its controls — under its id, and its group
 * (`PaneLeaf`) draws one composer over whichever id is its active tab.
 */
import type { AvailableCommand } from "@cawco/core/fleet";
import { createContext, type Snippet } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import type { ConversationFind } from "../find/conversation-find.svelte";
import type { SendExtras } from "../send-store";
import type { SuggestCandidate } from "../suggest.svelte";
import type { ComposerDraft } from "../transcript/composer-draft.svelte";
import type {
  StackLayer,
  StackNote,
  StackOffer,
} from "../transcript/composer-stack.svelte";
import type { ComposerFoot } from "../transcript/dock-foot.svelte";
import type { ComposerAsk } from "../transcript/grown-ask.svelte";

/** Everything the composer takes from the conversation it is writing to. */
export interface ComposerBinding {
  /** The agent answering here, by name, for what the composer says about it. */
  readonly agentName: string;
  /** The first ask parked here, which the composer grows into; null with none. */
  readonly ask: ComposerAsk | null;
  /** The note its session left the person while they were away, a card on the composer's stack until they put it away (AwayNoteCard). */
  readonly awayNote?: StackNote;
  readonly busy: boolean;
  readonly commands: AvailableCommand[];
  readonly draft: ComposerDraft;
  /** What `sendError` says is a failed command: its Try again (Composer `faultAgain`). */
  readonly faultAgain?: () => unknown;
  /** The conversation's find: its field grows on the composer while it is open (Composer `find`). */
  readonly find?: ConversationFind;
  /** The plan and the list of what waits, each a card on the composer's stack while its chip stands on the tray row, open or not. */
  readonly layers?: readonly StackLayer[];
  /** The conversation `@` names others from (Composer `mentionsFrom`); null names nothing. */
  readonly mentionsFrom: string | null;
  /** The field's hint, where the agent takes no `/` or `@`. */
  /** A line over the field: what a message does here, before one is sent (Composer `note`). */
  readonly note?: string;
  /** "Make this a project", or the project its answer joined, a card on the composer's stack (ProjectOffer). */
  readonly offer?: StackOffer;
  /** What the composer stands over the transcript's foot (Composer `ComposerFoot`). */
  readonly onfoot?: (foot: ComposerFoot) => void;
  onmenu: () => void;
  onstop: () => void;
  onsubmit: (text: string, extras: SendExtras, id: string) => void;
  /** The name the transcript's page goes by, which the composer's box takes its width from (DockBox, page-anchor.ts). */
  readonly pageAnchor: string;
  /** A side surface has the pane's whole width: the composer is out of reach with its transcript. */
  readonly pageAway: boolean;
  /** The width the page's words keep while a side surface has the whole pane, in px; 0 beside it (Split `pageHold`). */
  readonly pageHold: number;
  readonly paneVisible: boolean;
  readonly placeholder?: string;
  /** The tray row's chips: the plan's ring and the chip of what waits, which open their cards on the composer's stack; none with neither. */
  readonly planRing?: Snippet;
  /** The conversation whose sent messages the composer recalls. */
  readonly recallOf: string;
  /** What of its transcript rides with the tray row on a card's top: its foot fade and its "Jump to latest" (Composer `StackRow`). */
  readonly riders?: readonly HTMLElement[];
  /** The failed send never reached the hub and its words are back in the field: Send again stands on its line. */
  readonly sendAgain?: boolean;
  /** Why the last send failed, or the last command; empty when nothing did. */
  readonly sendError: string;
  readonly sending: boolean;
  /**
   * The conversation lending it, whose pane holds it: what stands in the
   * composer (a card grown out of it: a question, the away note) stands in
   * that conversation, as its transcript does (DockComposer).
   */
  readonly session: string;
  readonly suggest: { candidates: SuggestCandidate[] };
  /** Something stands in the composer's tray row, so the transcript keeps it clear. */
  readonly trayStands?: boolean;
}

/** The conversations drawn by their group's composer that can be written to, by id. */
export const composerBindings = new SvelteMap<string, ComposerBinding>();

/**
 * What a group's composer takes from the binding it is lent, as Composer's
 * props, for a story that spreads them: every one but the group's own (where
 * it stands, its tray, what it is showing). The group's own composer
 * (DockComposer) passes each by itself: spread, every prop it reads depended
 * on every one of them, and an ask answered drew the `/` menu's kept rows
 * again (slash-menu.svelte.ts).
 */
export const composerOf = (binding: ComposerBinding) => ({
  agentName: binding.agentName,
  ask: binding.ask,
  busy: binding.busy,
  commands: binding.commands,
  draft: binding.draft,
  faultAgain: binding.faultAgain,
  find: binding.find,
  mentionsFrom: binding.mentionsFrom,
  onfoot: binding.onfoot,
  onmenu: binding.onmenu,
  onstop: binding.onstop,
  onsubmit: binding.onsubmit,
  paneVisible: binding.paneVisible,
  note: binding.note,
  placeholder: binding.placeholder,
  planRing: binding.planRing,
  recallOf: binding.recallOf,
  sendAgain: binding.sendAgain,
  sendError: binding.sendError,
  sending: binding.sending,
  suggest: binding.suggest,
});

/**
 * The bindings a request's panes lend on the server, for the group's
 * composer the server draws over its active tab (PaneLeaf). Held per
 * request in context, never in a module: the server draws many readers'
 * pages. Each pane draws as a root of its own, after its group's markup
 * is laid down, so the group asks for its active pane's binding (`when`)
 * and draws its composer once the pane has lent it, or has drawn without
 * one (`settle`).
 */
export class ServedBindings {
  readonly #asked = new Map<
    string,
    {
      done: Promise<ComposerBinding | null>;
      give: (binding: ComposerBinding | null) => void;
    }
  >();

  #ask(id: string) {
    let asked = this.#asked.get(id);
    if (!asked) {
      let give: (binding: ComposerBinding | null) => void = () => undefined;
      const done = new Promise<ComposerBinding | null>((resolve) => {
        give = resolve;
      });
      asked = { done, give };
      this.#asked.set(id, asked);
    }
    return asked;
  }

  /** `id`'s pane lends its composer `binding`; null, it takes no messages here. */
  lend(id: string, binding: ComposerBinding | null): void {
    this.#ask(id).give(binding);
  }

  /** `id`'s pane has drawn: what it did not lend, it lends nothing. */
  settle(id: string): void {
    this.#ask(id).give(null);
  }

  /** What `id`'s pane lends, once it has drawn far enough to say. */
  when(id: string): Promise<ComposerBinding | null> {
    return this.#ask(id).done;
  }
}

const [getServed, setServed, hasServed] = createContext<ServedBindings>();

/** A group's served bindings, for the panes it draws on the server. */
export function provideServedBindings(): ServedBindings {
  return setServed(new ServedBindings());
}

/** The served bindings of the group drawing this pane on the server; none in the browser. */
export function servedBindings(): ServedBindings | undefined {
  return hasServed() ? getServed() : undefined;
}
