/**
 * The face's session for the agent offer's looks (TuneOfferScreen): the
 * real TuneSession, with the agent's part played. A value whose source
 * hands its edit to the agent (tune-offer-fixtures.ts `byAgent`) moves
 * and draws as any other; at its press (Keep for `mark` and `named`, its
 * own Ask the agent for `own`) it leaves the keep and the agent runs it:
 * sent, editing, then the page reads the element at the value (checked)
 * or at another one (missed). A state held still stands at once at its
 * step (`holds`). Nothing reaches a hub or a session.
 */
import {
  GRIP_FIELD,
  type TuneGrip,
  type TuneStep,
} from "@cawco/core/stage-tune";
import { byAgent } from "../tune-offer-fixtures";
import type { TuneAgentRun, TuneOfferLook, TuneOffers } from "../tune-offers";
import {
  type FieldKey,
  fieldKey,
  stepSaid,
  TuneSession,
  type TuneSessionDeps,
} from "../tune-session.svelte";

/** A step as a run says it: a figure with its size (`lg (12px)`), an ink by its name alone. */
const said = (step: TuneStep): string =>
  FIGURE.test(step.value) ? stepSaid(step) : step.name;
/** A value that is a figure (`12px`), not an ink. */
const FIGURE = /^\d/u;
/** A class's property part, dropped where the run names a written class by its value (`bg-transparent` says transparent). */
const CLASS_HEAD = /^(?:bg|text|border|outline|rounded)-/u;

/** How long the session takes to pick the brief up, then to make the edit, ms. */
const PICKED_UP_MS = 900;
const EDITED_MS = 2400;

/** A value the agent was handed: where its new value stands once it lands. */
export interface Landed {
  key: FieldKey;
  /** The value as the element computes it once the edit lands. */
  value: string;
}

export interface TuneOfferSessionDeps extends TuneSessionDeps {
  /** The agent's edit reached the page: the element stands at the value. */
  land: (landed: Landed) => void;
}

export class TuneOfferSession extends TuneSession {
  readonly #land: (landed: Landed) => void;
  readonly #timers = new Set<ReturnType<typeof setTimeout>>();
  look = $state<TuneOfferLook>("mark");
  /** A state held still: each run stands at once at this step; null plays it whole. */
  holds = $state<TuneAgentRun["kind"] | null>(null);
  /** The agent's edit lands on another value than the one asked for. */
  misses = $state(false);
  runs = $state<Partial<Record<FieldKey, TuneAgentRun>>>({});

  constructor(deps: TuneOfferSessionDeps) {
    super(deps);
    this.#land = deps.land;
  }

  /** Whether the face's element hands the field's edit to the agent at its scope. */
  offerOf(key: FieldKey): "write" | "agent" {
    const one = this.element;
    if (!one) {
      return "write";
    }
    const [property, field] = key.split(":");
    const parts =
      one.selection.properties
        .find((read) => read.property === property)
        ?.parts.filter((each) => each.field === field) ?? [];
    return parts.some((each) => {
      const reach = each.scopes[one.scope];
      return reach.writable && reach.sources.some((at) => byAgent(at.plan));
    })
      ? "agent"
      : "write";
  }

  /** A grip's field, for the marks. */
  gripKey(grip: TuneGrip): FieldKey {
    const { property, field } = GRIP_FIELD[grip];
    return fieldKey(property, field);
  }

  /** The face's element's changes waiting for the agent. */
  readonly waiting = $derived.by((): FieldKey[] => {
    const one = this.element;
    return one
      ? (Object.keys(one.fields) as FieldKey[]).filter(
          (key) => this.offerOf(key) === "agent"
        )
      : [];
  });

  /** What the face reads of the offers. */
  readonly offers = $derived<TuneOffers>({
    look: this.look,
    asking: this.waiting.length,
    offerOf: (key) => this.offerOf(key),
    runOf: (key) => this.runs[key] ?? null,
    onsend: () => this.#hand(this.waiting),
    onagain: (key) => this.#again(key),
  });

  /** Keep: with the `own` look, only what Tune writes; else the agent's changes handed over with it. */
  override async keep() {
    if (this.look !== "own") {
      this.#hand(this.waiting);
    }
    await super.keep();
  }

  /** A grip's or a field's own Ask the agent. */
  override ask(key: FieldKey): Promise<void> {
    this.#hand([key]);
    return Promise.resolve();
  }

  /** Each change handed to the agent: it leaves the keep, and its run starts (or stands at once at the step it holds). */
  #hand(keys: FieldKey[]) {
    for (const key of keys) {
      const view = this.field(key);
      if (!view?.step) {
        continue;
      }
      const to = view.step;
      const ends: TuneAgentRun = this.misses
        ? { kind: "missed", now: this.#writtenSaid(key), to: said(to) }
        : { kind: "checked", to: said(to) };
      this.reset(key);
      const steps: TuneAgentRun[] = [
        { kind: "sent" },
        { kind: "working" },
        ends,
      ];
      const held = steps.find((one) => one.kind === this.holds);
      if (held) {
        this.runs = { ...this.runs, [key]: held };
        if (held.kind === "checked") {
          this.#land({ key, value: to.value });
        }
        continue;
      }
      this.#play(key, steps, () => {
        if (ends.kind === "checked") {
          this.#land({ key, value: to.value });
        }
      });
    }
  }

  /** What the field stands on as written, as the face says a value: its step, else its class. */
  #writtenSaid(key: FieldKey): string {
    const [property, field] = key.split(":");
    const read = this.element?.selection.properties.find(
      (each) => each.property === property
    );
    const first = read?.parts.find((each) => each.field === field);
    const step = read?.steps.find((each) => each.token === first?.step);
    if (step) {
      return said(step);
    }
    return first ? first.set.replace(CLASS_HEAD, "") : "";
  }

  /** Asked again after a miss: the agent gets it right this time. */
  #again(key: FieldKey) {
    const run = this.runs[key];
    if (run?.kind !== "missed") {
      return;
    }
    this.#play(
      key,
      [{ kind: "sent" }, { kind: "working" }, { kind: "checked", to: run.to }],
      () => undefined
    );
  }

  /** A run played step by step: sent, editing after the session picks it up, its end once the edit lands. */
  #play(key: FieldKey, steps: TuneAgentRun[], landed: () => void) {
    const [sent, working, ends] = steps;
    if (!(sent && working && ends)) {
      return;
    }
    this.runs = { ...this.runs, [key]: sent };
    this.#after(PICKED_UP_MS, () => {
      this.runs = { ...this.runs, [key]: working };
    });
    this.#after(PICKED_UP_MS + EDITED_MS, () => {
      this.runs = { ...this.runs, [key]: ends };
      landed();
    });
  }

  #after(wait: number, then: () => void) {
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      then();
    }, wait);
    this.#timers.add(timer);
  }

  /** Every run stopped. */
  stop() {
    for (const timer of this.#timers) {
      clearTimeout(timer);
    }
    this.#timers.clear();
  }
}
