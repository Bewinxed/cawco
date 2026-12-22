/**
 * What the person sends to the session: Send, and each comment's Try again.
 */

import {
  type Pin,
  pinHeld,
  pinUnsent,
  writeAgain,
} from "@cawco/core/comments/model";
import { type HeldSends, waitsStill } from "@cawco/core/held-sends";
import { commentWords } from "@cawco/core/words/comments";
import { goesOnce } from "@cawco/core/words/held-sends";
import { previewWords } from "@cawco/core/words/preview";
import { failureWords } from "#lib/platform/hub-read.js";
import { retryComment, sendArtifact } from "./artifact-doc";
import type { PaneDoc } from "./pane-doc.svelte";
import type { PaneNotice } from "./pane-notice.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import type { PreviewFrame } from "./preview-frame.svelte";

/** How long a comment the hub hasn't had is given to reach it, once the pane's link is opened again, before its Try again says it didn't. Our call. */
const REACH_HUB_MS = 10_000;
export interface PaneSendDeps {
  readonly instanceId: () => string;
  readonly paneDoc: PaneDoc;
  readonly paneNotice: PaneNotice;
  readonly paneSubject: PaneSubject;
  readonly previewFrame: PreviewFrame;
}
export class PaneSend {
  readonly #deps: PaneSendDeps;

  sending = $state(false);

  /** The comments whose Try again is on its way. */
  pinsRetrying = $state.raw<ReadonlySet<string>>(new Set());

  /** The pane's own link to the hub stands lost. */
  get linkLost(): boolean {
    return this.#deps.paneDoc.docSync.state === "lost";
  }

  /** What comment `pin` waits for on the artifact's project, no session having it yet (core held-sends.ts); null once one has. */
  readonly heldFor = (pin: Pin): HeldSends | null =>
    waitsStill(pin.waitedAt, this.#deps.paneDoc.view?.waits ?? undefined);

  /**
   * Why comment `id` hasn't reached the session, in words, when it is
   * held on the project ({@link heldFor}), or owed for a reason: a delivery of it no one took (the hub's `notSent`),
   * or the pane's link has stood down past its grace while it is unsent and
   * not held back: the hub can't be reached, and it goes
   * once the hub is back. Inside the grace a reopening link says nothing,
   * and no close code is ever his to read here. Said while it is unsent,
   * and on a sent one too while a resolve, reopen or delete of it the hub
   * refused is kept (core `keepAside`): that act hasn't reached the hub.
   */
  readonly notSentWhy = (pin: Pin): string | null => {
    const kept = this.#deps.paneDoc.refusedReplies[pin.id];
    if (kept && (kept.resolved !== undefined || kept.deleted)) {
      return kept.why;
    }
    const held = this.heldFor(pin);
    if (held) {
      return goesOnce(held);
    }
    if (pin.resolvedAt || !pinUnsent(pin)) {
      return null;
    }
    return (
      kept?.why ??
      pin.notSent?.why ??
      (this.linkLost && !pinHeld(pin) ? commentWords.hubUnreached : null)
    );
  };

  /** Resolves once the pane's link stands again, and what the person wrote is on the hub; rejects, saying why, when it doesn't within {@link REACH_HUB_MS}. */
  readonly reachedHub = () =>
    new Promise<void>((resolve, reject) => {
      const started = Date.now();
      const look = setInterval(() => {
        if (this.#deps.paneDoc.docSync.state === "synced") {
          clearInterval(look);
          resolve();
        } else if (Date.now() - started > REACH_HUB_MS) {
          clearInterval(look);
          reject(new Error(commentWords.notReachedHub));
        }
      }, 200);
    });

  /**
   * A comment's Try again (its row's, its thread's), for one not sent. What
   * the hub refused of it is written again. While the link is lost it is
   * opened again, and the comment goes by itself once it is on the hub. One whose delivery no one took goes now. A Try
   * again no one took says why on the pin itself (the hub's `notSent`,
   * which the doc brings back) as well as in the band over the page.
   */
  retryPin = async (id: string) => {
    if (!this.#deps.paneSubject.artifact || this.pinsRetrying.has(id)) {
      return;
    }
    this.pinsRetrying = new Set([...this.pinsRetrying, id]);
    try {
      const { doc, refusedReplies } = this.#deps.paneDoc;
      if (doc && this.#deps.paneDoc.refusedPins.some((one) => one.id === id)) {
        const pin = this.#deps.paneDoc.letGoRefused(id);
        if (pin) {
          const { notSent: _why, ...again } = pin;
          doc.commentAgain(again);
          this.#deps.previewFrame.post({ type: "cawco:commented", pin: again });
        }
      } else if (refusedReplies[id]) {
        this.retryRefused(this.#deps.paneSubject.artifact.id, id);
      } else if (this.linkLost) {
        this.#deps.paneDoc.relink();
        await this.reachedHub();
      } else {
        await retryComment(
          this.#deps.instanceId(),
          this.#deps.paneSubject.artifact.id,
          id
        );
      }
    } catch (error) {
      this.#deps.paneNotice.say({ message: failureWords(error), again: null });
    } finally {
      this.pinsRetrying = new Set(
        [...this.pinsRetrying].filter((one) => one !== id)
      );
    }
  };
  constructor(deps: PaneSendDeps) {
    this.#deps = deps;
  }

  /*
   * The setup page is done once the person sends it from the page (its own
   * `cawco.send`, which stamps the doc's `sentAt`): on a phone its sheet
   * stands over the thread, where Caw answers with the files and "Open the
   * board". The `sentAt` it opened with is not a send.
   */
  /**
   * Send: the hub's send, which applies a setup page's name, shape and
   * place first and tells the session of the page's picks. A refusal is
   * said in the band over the page, and the picks stay unsent.
   */
  async sendAll(control: "panel-head" | "panel-more") {
    if (!this.#deps.paneSubject.artifact || this.sending) {
      return;
    }
    this.sending = true;
    try {
      await sendArtifact(
        this.#deps.instanceId(),
        this.#deps.paneSubject.artifact.id,
        control
      );
    } catch (error) {
      this.#deps.paneNotice.say({ message: failureWords(error), again: null });
    } finally {
      this.sending = false;
    }
  }

  /**
   * A refused write's Try again on pin `id`: its delete, or its resolve or
   * reopen, and each of its replies' words written into the pane's doc
   * again, now the hub's (artifact-doc.ts `again`), and let go of once
   * written; one still refused stays with why.
   */
  retryRefused(artifactKey: string, id: string) {
    const kept = this.#deps.paneDoc.refusedReplies[id];
    if (!(kept && this.#deps.paneDoc.doc)) {
      throw new Error(previewWords.lostComments.again);
    }
    const { left, why } = writeAgain(
      this.#deps.paneDoc.refusedReplies,
      id,
      this.#deps.paneDoc.doc
    );
    this.#deps.paneDoc.keepReplies(artifactKey, left);
    if (why) {
      throw new Error(why);
    }
  }
}
