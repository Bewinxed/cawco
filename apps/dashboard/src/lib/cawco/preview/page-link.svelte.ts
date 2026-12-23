/**
 * A page's own link to the hub, as the frame that holds it hears it
 * (`cawco:sync`, overlay artifact.ts `Link`), and its two ways back once it
 * stands down: a pass that ran out is entered again, and a page whose
 * address is another's by now is loaded where it is served. The artifact panel's pane (pane-doc.svelte.ts) and the
 * Decisions tab's frame (PageFrame) each hold one.
 *
 * The lock refuses a socket whose pass ended or was replaced since the page
 * loaded (hub preview.ts `atTheLock`, a 401 the browser says only as code
 * 1006). Only a new entry gives the browser a pass the page's next open
 * carries, with no reload, so a link that stands down enters again. One still
 * down once the hub stands is at an address that serves it no more (its port
 * went to another while the tab slept, hub preview-ports.ts `reclaimOne`).
 */
import { Backoff, RETRY_FIRST_MS } from "@cawco/core/backoff";
import { detach } from "@cawco/core/detach";
import { previewWords } from "@cawco/core/words/preview";
import { untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { keepOpenWrites, LINK_DOWN_MS } from "./artifact-doc";
import { enterBeside } from "./pass";

/** An entry that did not land (a laptop awake before its network) is made again while the link stands down. */
const ENTRY_AGAIN = {
  firstMs: RETRY_FIRST_MS,
  mostMs: 30_000,
  giveUp: {
    never:
      "a page left open comes back with its network, and the Decisions tab has no Try again: each entry is one small ask of the hub, and only while the link stands down",
  },
} as const;

/**
 * How long the page's link has to come back once the hub stands, before the
 * page is read as standing where the hub serves it no more, ms: past
 * y-websocket's longest wait between two tries (2.5 s) and an entry made
 * beside it. Our call.
 */
const GONE_AFTER_MS = 6000;

/** What closed the page's link, as the page said it (artifact.ts `closedBecause`). */
const lostWhy = (error: unknown): string =>
  typeof error === "string" ? error : previewWords.linkClosed;

export interface PageLinkDeps {
  /** The artifact the page is; null while the frame holds none. */
  readonly artifactId: () => string | null;
  /** Whether the frame's own link to the hub stands: the hub can be reached from here. */
  readonly hubStands: () => boolean;
  /** Loads the page again where the hub serves it now. */
  readonly loadElsewhere: () => void;
  /** The origin the page stands on; null while it isn't known. */
  readonly origin: () => string | null;
  readonly post: (message: { type: "cawco:reconnect" }) => void;
}

export class PageLink {
  readonly #deps: PageLinkDeps;

  /** What closed the link, while it stands lost. */
  #lost = $state<string | null>(null);

  readonly #isLost = $derived(this.#lost !== null);

  /** The link was lost to silence (overlay artifact.ts `Link.silent`): its silence was the grace. */
  #silent = $state(false);

  /** The link has stood lost {@link LINK_DOWN_MS} from its first close, whatever each close said, or was lost to silence. */
  #stoodDown = $state(false);

  /** What closed the link, word for word, once it stands down; null while it stands, or for a drop y-websocket reopens. */
  readonly down = $derived(this.#stoodDown ? this.#lost : null);

  readonly #isDown = $derived(this.down !== null);

  readonly #hubStands = $derived.by(() => this.#deps.hubStands());

  constructor(deps: PageLinkDeps) {
    this.#deps = deps;
    $effect(() => {
      if (!this.#isLost) {
        this.#stoodDown = false;
        return;
      }
      if (this.#silent) {
        this.#stoodDown = true;
        return;
      }
      const said = setTimeout(() => {
        this.#stoodDown = true;
      }, LINK_DOWN_MS);
      return () => clearTimeout(said);
    });
    // Down: the socket's own backoff goes on, carrying a pass entered once in
    // the spell, whatever ended the one it loaded with, and once more as the
    // hub comes back.
    $effect(() => {
      if (!this.#isDown) {
        return;
      }
      track(this.#hubStands);
      const again = new Backoff(ENTRY_AGAIN);
      let live = true;
      let next: ReturnType<typeof setTimeout> | undefined;
      const enter = async () => {
        const refused = await this.enterAgain();
        const step = live && refused !== null ? again.failed() : null;
        if (step?.kind === "wait") {
          next = setTimeout(() => detach(enter(), "page link entry"), step.ms);
        }
      };
      untrack(() => detach(enter(), "page link entry"));
      return () => {
        live = false;
        clearTimeout(next);
      };
    });
    // The hub stands and the page's link stays down: its address is another's by now.
    $effect(() => {
      if (!(this.#isDown && this.#hubStands)) {
        return;
      }
      const gone = setTimeout(
        () => detach(this.#leaveGone(), "page left its address"),
        GONE_AFTER_MS
      );
      return () => clearTimeout(gone);
    });
  }

  /** The page's word on its link (`cawco:sync`). */
  heard(message: Record<string, unknown>) {
    this.#lost = message.state === "lost" ? lostWhy(message.error) : null;
    this.#silent = message.state === "lost" && message.silent === true;
  }

  /** Another page stands in the frame, or none: nothing is known of its link. */
  reset() {
    this.#lost = null;
    this.#silent = false;
  }

  /**
   * The page's socket opened again through the entry a frame's load takes
   * (preview/pass.ts), its page not loaded again. Null once the entry
   * landed, else why the hub gave none.
   */
  async enterAgain(): Promise<string | null> {
    const origin = this.#deps.origin();
    if (!origin) {
      return null;
    }
    const refused = await enterBeside(origin);
    this.#deps.post({ type: "cawco:reconnect" });
    return refused;
  }

  /**
   * The page's own link never comes back where it stands: what it shows that
   * the hub never had is kept first, over the dashboard's own way to the hub
   * (artifact-doc.ts `keepOpenWrites`), and then the page is loaded where it
   * is served now. One whose writes weren't kept stays as it stands, said as
   * out of the hub's reach, until the hub next comes back.
   */
  async #leaveGone(): Promise<void> {
    const id = this.#deps.artifactId();
    if (!id) {
      return;
    }
    try {
      await keepOpenWrites(id);
    } catch (error) {
      console.warn("[cawco] this page's writes weren't kept:", error);
      return;
    }
    if (this.#isDown && id === this.#deps.artifactId()) {
      this.#deps.loadElsewhere();
    }
  }
}
