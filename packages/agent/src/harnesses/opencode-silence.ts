/**
 * How long an OpenCode server has answered nobody, and what its process did
 * meanwhile: the questions CawCo really asked it (opencode-activity.ts), so a
 * computer that slept, or an agent that itself stood still, is no silence of
 * the server's. An answer of any kind ends it, an agent's start begins it anew.
 */
import { cpuTimeUsed, processTable } from "@cawco/core/process-identity";

/**
 * What a silent server's process does: `still`, it stands (stopped, or
 * waiting on something that doesn't come); `disk`, it waits in the kernel,
 * where no signal reaches it; `busy`, it runs, or waits its turn to on a
 * loaded computer, and may answer yet.
 */
type Standing = "busy" | "disk" | "still";

export interface Silence {
  /** The questions in a row left unanswered. */
  readonly asked: number;
  /** Since the first of them was asked, ms. */
  readonly forMs: number;
  readonly standing: Standing;
}

/** A question as it was asked: when, and the processor time the server had used by then, in microseconds. */
export interface Asked {
  readonly at: number;
  readonly cpu: number | undefined;
}

/**
 * The share of a core under which a process stands still. Ours: a stopped or
 * deadlocked one uses none, and a server's event loop that still turns, which
 * would answer, uses several times this at rest.
 */
const STILL_SHARE = 0.001;

export class ServerSilence {
  readonly #pid: number;
  /** The first question of the silence, how many followed, and whether its process was ever seen running or ready to. */
  #spell: { asked: number; first: Asked; ran: boolean } | undefined;
  /** The silence as its last unanswered question left it. */
  now: Silence | undefined;

  constructor(pid: number) {
    this.#pid = pid;
  }

  async asking(): Promise<Asked> {
    return { at: Date.now(), cpu: await cpuTimeUsed(this.#pid) };
  }

  answered(): void {
    this.#spell = undefined;
    this.now = undefined;
  }

  async unanswered(question: Asked): Promise<void> {
    const cpu = await cpuTimeUsed(this.#pid);
    const state =
      (await processTable()).find(({ pid }) => pid === this.#pid)?.state ?? "";
    const { asked, first, ran } = this.#spell ?? {
      asked: 0,
      first: question,
      ran: false,
    };
    this.#spell = {
      asked: asked + 1,
      first,
      ran: ran || state.startsWith("R"),
    };
    const forMs = Date.now() - first.at;
    const used =
      cpu === undefined || first.cpu === undefined
        ? Number.POSITIVE_INFINITY
        : cpu - first.cpu;
    const stands = !this.#spell.ran && used <= STILL_SHARE * forMs * 1000;
    let standing: Standing = "busy";
    if (stands) {
      // `D` on Linux, `U` on macOS: the uninterruptible wait, as `ps` prints it.
      standing =
        state.startsWith("D") || state.startsWith("U") ? "disk" : "still";
    }
    this.now = { asked: this.#spell.asked, forMs, standing };
  }
}

/** A person's press of Stop: its request, and when it reached this machine, ms. */
export interface Press {
  readonly at: number;
  readonly id: string;
}

/**
 * How long after its words were said a press can answer them. Ours: they go
 * to the hub and on to a screen, and somebody reads them; a press nearer than
 * this was on its way already.
 */
const ANSWERS_AFTER_MS = 1000;

/**
 * A person's presses of Stop on one conversation whose stop isn't done. The
 * first asks for its end. Ending a server that runs takes one that answers
 * the words asking for it: two at once, or Stop on a desk and on a phone, are
 * one wish, whoever heard first. A press the hub sends again after its link
 * broke is the same press, by its request.
 */
export class StopPresses {
  /** Whether a press answered {@link said}. */
  answered = false;
  readonly #ids = new Set<string>();
  #saidAt: number | undefined;

  /** Whether a person pressed at all, and not only the hub tried again. */
  get any(): boolean {
    return this.#ids.size > 0;
  }

  press({ at, id }: Press): void {
    if (
      this.#saidAt !== undefined &&
      !this.#ids.has(id) &&
      at >= this.#saidAt + ANSWERS_AFTER_MS
    ) {
      this.answered = true;
    }
    this.#ids.add(id);
  }

  /** The person is told that another press ends the server. */
  said(): void {
    this.#saidAt ??= Date.now();
  }
}
