/**
 * The place question's answer as the person makes it (PlaceAsk.svelte): a
 * machine, and a new folder or one that is there already. What either would
 * do is read from the machine before anything runs, a moment after the
 * person stops typing; only the newest read stands. Add folder sends what
 * was read: the yes a copy asks for, and the project a connected folder's
 * codebase already belongs to.
 */
import { detach } from "@cawco/core/detach";
import { nameSlug } from "@cawco/core/name-slug";
import type { FindPlan, NewFolderPlan } from "@cawco/core/project-folders";
import { failureWords } from "#lib/platform/hub-read.js";
import { newestRead } from "#lib/platform/newest-read.js";

/** The two ways to give a folder. */
export type PlaceHow = "new" | "existing";

/** What the draft reads and sends through. */
export interface PlaceAskHub {
  /** Connects a folder that is there; `joins` the project it makes one with this. */
  connect: (
    machineId: string,
    path: string,
    joins: string | null
  ) => Promise<unknown>;
  /** Makes a new one; `approved` the yes its preview asked for. */
  make: (
    machineId: string,
    path: string,
    approved: string | null
  ) => Promise<unknown>;
  previewExisting: (machineId: string, path: string) => Promise<FindPlan>;
  previewNew: (machineId: string, path: string) => Promise<NewFolderPlan>;
}

/** What pressing Add folder would do, as last read. */
export type PlacePlan =
  | { state: "none" }
  | { state: "checking" }
  | {
      approved: string | null;
      joins: string | null;
      lines: string[];
      state: "ready";
    }
  | { state: "refused"; why: string };

/** The wait before a typed folder is read: the person has stopped typing. */
const SETTLE_MS = 400;

export class PlaceAskDraft {
  readonly #hub: PlaceAskHub;
  readonly #newest = newestRead();
  #timer: ReturnType<typeof setTimeout> | undefined;

  machineId = $state<string | null>(null);
  how = $state<PlaceHow>("new");
  path = $state("");
  plan = $state.raw<PlacePlan>({ state: "none" });
  sending = $state(false);
  /** Why the folder was not added, in the hub's words. */
  refused = $state<string | null>(null);

  /** `opened`: the folder a session suggested, or the one machine that fits. */
  constructor(
    hub: PlaceAskHub,
    project: string,
    opened: { machineId: string | null; path: string | null }
  ) {
    this.#hub = hub;
    this.machineId = opened.machineId;
    this.how = opened.path ? "existing" : "new";
    this.path = opened.path ?? `~/${nameSlug(project) || "project"}`;
    this.#read(0);
  }

  readonly ready = $derived(this.plan.state === "ready" && !this.sending);

  pickMachine(machineId: string | null): void {
    this.machineId = machineId;
    this.#read(0);
  }

  pickHow(how: PlaceHow): void {
    this.how = how;
    this.#read(0);
  }

  type(path: string): void {
    this.path = path;
    this.#read(SETTLE_MS);
  }

  /** Stops what is still to be read: the question went. */
  leave(): void {
    clearTimeout(this.#timer);
    this.#newest.next();
  }

  #read(after: number): void {
    clearTimeout(this.#timer);
    const newest = this.#newest.next();
    const { machineId, how } = this;
    const path = this.path.trim();
    this.refused = null;
    if (!(machineId && path)) {
      this.plan = { state: "none" };
      return;
    }
    this.plan = { state: "checking" };
    const land = (plan: PlacePlan) => {
      if (newest()) {
        this.plan = plan;
      }
    };
    this.#timer = setTimeout(() => {
      detach(
        this.#planned(how, machineId, path).then(land, (error: unknown) =>
          land({ state: "refused", why: failureWords(error) })
        ),
        "read what adding the folder would do"
      );
    }, after);
  }

  async #planned(
    how: PlaceHow,
    machineId: string,
    path: string
  ): Promise<PlacePlan> {
    const read =
      how === "new"
        ? { ...(await this.#hub.previewNew(machineId, path)), joins: null }
        : {
            ...(await this.#hub.previewExisting(machineId, path)),
            approved: null,
          };
    const { forecast } = read;
    return forecast.state === "blocked"
      ? { state: "refused", why: `${forecast.why} ${forecast.todo}`.trim() }
      : {
          state: "ready",
          lines: forecast.lines,
          approved: read.approved,
          joins: read.joins?.id ?? null,
        };
  }

  /** Add folder: what was read, done. The question leaves on the hub's word. */
  async add(): Promise<void> {
    const { plan, machineId, how } = this;
    if (!(plan.state === "ready" && machineId) || this.sending) {
      return;
    }
    this.sending = true;
    this.refused = null;
    const path = this.path.trim();
    try {
      await (how === "new"
        ? this.#hub.make(machineId, path, plan.approved)
        : this.#hub.connect(machineId, path, plan.joins));
    } catch (error) {
      this.refused = failureWords(error);
    } finally {
      this.sending = false;
    }
  }
}
