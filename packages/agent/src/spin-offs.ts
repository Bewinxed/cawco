/**
 * Spin-offs: throwaway sessions, kept out of the catalogs the rails read.
 * Their transcripts outlive the session, so a discard that comes after its
 * process ended still finds them. Where one runs is its own folder's to say,
 * as any session's is (own-folders.ts).
 */

import { detach } from "@cawco/core/detach";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { CAWCO_SCRATCH_TAG } from "@cawco/core/scratch-tag";
import { StoreUnread } from "./conversation-store";
import type { Harness } from "./harness";
import { harness as harnessOf } from "./harnesses";
import { gaugeTables } from "./memory";
import { warn } from "./session-log";

/** What the spin-offs read of the sessions around them. */
export interface SpinOffHost {
  /** Tells the transcript index a transcript this machine deleted. */
  transcriptDeleted: (sessionId: string) => Promise<void>;
}

/**
 * A spin-off's transcript, kept out of the catalogs the rails read. The tag
 * is the whole test there, so the harness that owns the session applies it.
 */
interface SpinOff {
  dir: string;
  harness: HarnessKind;
  sessionId?: string;
  /** Whether the tag question is closed: applied, or moved by whoever kept it. */
  tagged?: boolean;
}

export class SpinOffs {
  readonly #host: SpinOffHost;

  constructor(host: SpinOffHost) {
    this.#host = host;
    gaugeTables("supervisor", { spinOffs: this.#running });
  }

  /** Spin-offs running here, by instance. Outlives its session: a discard can arrive after the query already ended. */
  readonly #running = new Map<string, SpinOff>();

  /**
   * `instanceId` is spawned in `dir` on `harness`, as a spin-off or not
   * (`scratch`): each spawn says for itself, so a relaunch of one that has
   * since been kept stops being tagged as scratch.
   */
  spawned(
    instanceId: string,
    {
      dir,
      harness,
      scratch,
    }: { dir: string; harness: HarnessKind; scratch: boolean }
  ): void {
    if (scratch) {
      this.#running.set(instanceId, {
        ...this.#running.get(instanceId),
        dir,
        harness,
      });
    } else {
      this.#running.delete(instanceId);
    }
  }

  /**
   * A discarded spin-off's transcript thrown away. `named` is what the stop
   * says of it, for a spin-off this agent no longer holds.
   */
  async discard(
    instanceId: string,
    named: { dir: string; sessionId: string; harness: HarnessKind } | undefined
  ): Promise<void> {
    const spinOff = this.#running.get(instanceId) ?? named;
    if (!spinOff?.sessionId) {
      return;
    }
    const adapter = harnessOf(spinOff.harness);
    try {
      await adapter?.deleteSession(spinOff.sessionId, spinOff.dir);
      await this.#host.transcriptDeleted(spinOff.sessionId);
    } catch (error) {
      // One discarded before its first message may be in no store yet, and one
      // never used can't say so. Any other may hold it: the discard waits.
      if (!(error instanceof StoreUnread && error.never)) {
        throw error;
      }
      console.warn(`[spin-offs] ${instanceId}: ${error.message}`);
    }
    this.#running.delete(instanceId);
  }
  /** The harness session a spin-off turned out to be writing, from its init frame. */
  noteQuestSession(
    instanceId: string,
    sessionId: string,
    harness: HarnessKind
  ): void {
    const spinOff = this.#running.get(instanceId);
    if (!spinOff || spinOff.sessionId === sessionId) {
      return;
    }
    spinOff.sessionId = sessionId;
    spinOff.harness = harness;
    spinOff.tagged = false;
  }
  /**
   * Keeps a spin-off out of the catalogs the rails read. Applied at the end of
   * the first turn rather than at init, because until the session has said
   * something there may be no transcript for a tag to live on. Fire-and-forget,
   * tried again next turn if it does not land.
   */
  tagQuest(instanceId: string, adapter: Harness): void {
    const spinOff = this.#running.get(instanceId);
    if (!spinOff?.sessionId || spinOff.tagged) {
      return;
    }
    // A harness that keeps no tag (pi) refuses one: nothing to try again.
    if (!adapter.capabilities.tagSession) {
      spinOff.tagged = true;
      return;
    }
    const { sessionId, dir } = spinOff;
    spinOff.tagged = true;
    detach(
      adapter
        .tagSession(sessionId, CAWCO_SCRATCH_TAG, dir)
        .catch((error: unknown) => {
          spinOff.tagged = false;
          warn(`could not tag spin-off ${sessionId}: ${error}`);
        }),
      "adapter"
    );
  }
  /** A session whose tag someone has just set by hand is no longer ours to set. */
  closeTagging(sessionId: unknown): void {
    for (const spinOff of this.#running.values()) {
      if (spinOff.sessionId === sessionId) {
        spinOff.tagged = true;
      }
    }
  }
}
