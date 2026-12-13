<script lang="ts" module>
  import { holdingCheckout } from "@cawco/core/machine-starts";
  import { moveSize } from "@cawco/core/move";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { track } from "#lib/platform/track.js";
  import { connectionStore } from "../hub/socket.svelte";
  import { ASK_SETTLE_MS, KeyedRead } from "../keyed-read.svelte";
  import { moveEstimate } from "../move.svelte";
  import { checkoutOf, checkoutOn, type ProjectRow } from "../projects";
  import { hostOf, machineOf, tilde } from "./folder-read";

  /** What a move reads of the form. */
  interface Where {
    readonly continueFrom: unknown;
    readonly cwd: string;
    readonly machineIds: string[];
    /** The folder the form names: the one opened on, or the project's picked. */
    readonly named: { machineId: string; path: string } | null;
    readonly project: ProjectRow | undefined;
    readonly repo: string | undefined;
  }

  /**
   * Moving the project's folder to the one machine chosen, before the
   * session starts there: the hub's estimate of it, and step 2, its yes.
   */
  export class Move {
    readonly #draft: Where;
    fromPick = $state<string>();
    asked = $state(false);
    // A destination typed over the hub's, and its chip unlocked, go as the
    // machine changes.
    at = $derived.by((): string | undefined => {
      track(this.to);
      return undefined;
    });
    unlocked = $derived.by(() => {
      track(this.to);
      return false;
    });

    constructor(draft: Where, fromPick?: string, asked = false) {
      this.#draft = draft;
      this.fromPick = fromPick;
      this.asked = asked;
    }

    readonly checkouts = $derived.by(
      () =>
        this.#draft.project?.places.filter((one) => one.kind === "checkout") ??
        []
    );
    /** The checkout holding the folder the form names. */
    readonly #named = $derived.by(() => {
      const { named } = this.#draft;
      const there = this.checkouts.filter(
        (one) => one.machineId === named?.machineId
      );
      return named ? holdingCheckout(there, named.path) : undefined;
    });
    /** One machine, the folder named on another, or none and no checkout there. */
    readonly to = $derived.by(() => {
      const { project, machineIds, continueFrom, repo } = this.#draft;
      const [target] = machineIds;
      if (
        !project ||
        machineIds.length !== 1 ||
        continueFrom ||
        repo !== undefined
      ) {
        return null;
      }
      const named = this.#named;
      return (named ? named.machineId !== target : !checkoutOn(project, target))
        ? target
        : null;
    });
    /** Move from: offered when the form names no folder and there are several. */
    readonly choice = $derived(
      this.to && !this.#named && this.checkouts.length > 1 ? this.checkouts : []
    );
    readonly from = $derived.by(
      () =>
        this.#named ??
        this.checkouts.find((one) => one.id === this.fromPick) ??
        (this.#draft.project && checkoutOf(this.#draft.project))
    );
    readonly #estimate = new KeyedRead(
      () => {
        const { to, from } = this;
        const project = this.#draft.project?.id;
        const online = (id: string) => machineOf(id)?.status === "online";
        return project && to && from && connectionStore.hub === "connected"
          ? {
              project,
              to,
              from: from.id,
              at: this.at,
              on: [online(to), online(from.machineId)],
            }
          : null;
      },
      async ({ project, to, from, at }, signal) => ({
        project,
        estimate: await moveEstimate(project, to, { from, path: at }, signal),
      }),
      ASK_SETTLE_MS
    );
    get estimate() {
      return this.#estimate.value?.estimate;
    }
    /** What a yes covers changed since it was read: read it again. */
    again(): void {
      this.#estimate.again();
    }
    readonly moving = $derived(
      Boolean(
        this.to &&
        this.estimate?.needed &&
        !this.estimate.refused &&
        this.estimate.ask
      )
    );
    /** The folder there is a clone of the project already: it starts in it. */
    readonly already = $derived(
      Boolean(this.to && this.estimate?.needed === false)
    );
    readonly step = $derived(this.asked && this.moving);
    readonly destination = $derived.by(
      () =>
        this.at ??
        (this.estimate?.display ||
          `~/${this.#draft.cwd.trim().split("/").filter(Boolean).pop() ?? ""}`)
    );
    /** What a clone of the project fetches, from any estimate of it. */
    readonly bytes = $derived.by(() => {
      const { last } = this.#estimate;
      const sized =
        last?.project === this.#draft.project?.id ? last?.estimate : undefined;
      return sized?.needed ? sized.bytes + sized.lfsBytes : undefined;
    });
    /** What Move & start does first and what it fetches, or why it can't. */
    readonly reading = $derived.by((): string => {
      const { to, estimate, from } = this;
      const { project } = this.#draft;
      if (!(project && to) || estimate?.needed === false) {
        return "";
      }
      if (!estimate || estimate.refused) {
        return (
          this.#estimate.error ?? estimate?.refused ?? spawnWords.form.reading
        );
      }
      const bytes = estimate.bytes + estimate.lfsBytes;
      const size = bytes > 0 ? ` (${moveSize(bytes)})` : "";
      const host = hostOf(from?.machineId ?? "");
      const work =
        estimate.uncommittedFiles > 0 ? spawnWords.form.moveWork(host) : "";
      // A project of several folders names the one it moves.
      const what =
        this.checkouts.length > 1 && from ? tilde(from.path) : project.name;
      return spawnWords.form.moveReading(what, hostOf(to), work, size);
    });
    /** A move that can't run yet holds Start: its refusal on the line, its reading where shown. */
    get hold(): ["line" | "shown", string | false] {
      const refused = this.#estimate.error || this.estimate?.refused;
      return [
        refused ? "line" : "shown",
        this.to !== null && !(this.moving || this.already) && this.reading,
      ];
    }
  }
</script>

<script lang="ts">
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import MoveAskBody from "../move/MoveAsk.svelte";

  let { move }: { move: Move } = $props();
  const ask = $derived(move.step ? move.estimate?.ask : undefined);
</script>

{#if ask}
  <div data-slot="tray" class="pt-space-2" in:unfold out:unfold>
    <MoveAskBody {ask} />
  </div>
{/if}
