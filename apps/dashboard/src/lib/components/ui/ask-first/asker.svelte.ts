/**
 * The app's one way to ask before doing (DESIGN.md, Flow: "Ask beside the
 * thing the question is about"): one question at a time, asked where the
 * act was pressed, and its answer. In a floating surface (a menu, a
 * popover) the surface itself becomes the question (AskFirst); on a row or a
 * page it unfolds in place (cawco AskHere). Both read the one Asker.
 *
 *   const asker = new Asker<AskFirstRequest>();
 *   await asker.ask({ title: "Remove X?", confirmLabel: "Remove", … });
 *
 * The confirm runs the work (`accept`) and stays `running` until it ends;
 * work that throws keeps the question with its refusal (`refused`, in the
 * refuser's words), the confirm the way to try again; work that went ends
 * the question.
 */
import type { Component } from "svelte";
import type { SVGAttributes } from "svelte/elements";
import { failureWords } from "#lib/platform/hub-read.js";

/** What any question needs: the work its confirm button starts. */
export interface Askable {
  run: () => Promise<unknown>;
}

/** A question as it is drawn, in a surface or in the page. */
export interface AskFirstRequest extends Askable {
  /** The consequence, in plain words. Several strings are several paragraphs. */
  body?: string | readonly string[];
  cancelLabel?: string;
  /**
   * The confirm button: the verb and its reach ("Remove machine"); a
   * function where a choice in the question changes the reach ("Delete
   * project and files"), read live.
   */
  confirmLabel: string | (() => string);
  destructive?: boolean;
  /**
   * Paints the confirm button as a consequential grant, shield and warning
   * tint (DESIGN.md, The Consequential Grant Rule): it allows more than a
   * person has allowed so far.
   */
  grant?: boolean;
  /** The confirm's glyph, so its pending wording is drawn beside it (DESIGN.md, Buttons: Pending). */
  icon?: Component<SVGAttributes<SVGSVGElement>>;
  /** What the confirm button says while `run` runs ("Removing…"). */
  pendingLabel: string;
  /** The question. Name the thing here. */
  title: string;
}

/**
 * One question at a time, and its answer: what a surface or a place in the
 * page reads and answers through. A new ask while one stands declines the
 * first.
 */
export class Asker<R extends Askable> {
  #pending = $state<(R & { resolve: (ok: boolean) => void }) | null>(null);
  /** The confirmed work runs. */
  running = $state(false);
  /** Why the last confirmed work was refused (the question stays), or null. */
  refused = $state<string | null>(null);

  get pending(): R | null {
    return this.#pending;
  }

  /** Ask, then run the work. Resolves true once it has run, false if declined. */
  ask(request: R): Promise<boolean> {
    this.#pending?.resolve(false);
    this.refused = null;
    return new Promise<boolean>((resolve) => {
      this.#pending = { ...request, resolve };
    });
  }

  /** The reader declined: the question ends unanswered. Work already sent can't be called back, so it waits. */
  dismiss(): void {
    if (this.running) {
      return;
    }
    const settle = this.#pending?.resolve;
    this.#pending = null;
    this.refused = null;
    settle?.(false);
  }

  /**
   * The reader confirmed: the work runs, and the question ends once it has
   * (unless it was dismissed or replaced meanwhile). Work that throws keeps
   * the question, its refusal in `refused`. Answers whether it went.
   */
  async accept(): Promise<boolean> {
    const asked = this.#pending;
    if (!asked || this.running) {
      return false;
    }
    this.running = true;
    this.refused = null;
    try {
      await asked.run();
    } catch (error) {
      this.refused = failureWords(error);
      return false;
    } finally {
      this.running = false;
    }
    if (this.#pending === asked) {
      this.#pending = null;
      asked.resolve(true);
    }
    return true;
  }
}
