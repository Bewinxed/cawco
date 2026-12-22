/**
 * What the pane is showing: its session's panel, the artifact in it, and who owns it.
 */
import type { SentTo } from "@cawco/core/held-sends";
import { machineLabel } from "@cawco/core/machine-names";
import { type Named, named } from "@cawco/core/named";
import { designOf } from "@cawco/core/stage";
import { resolveSessionTitle } from "@cawco/core/title";
import { previewWords } from "@cawco/core/words/preview";
import { type PaneSession, paneFleet } from "./pane-fleet";

export interface PaneSubjectDeps {
  readonly instanceId: () => string;
}
/** A session's title, in both its forms. */
const titleOf = ({ cwd, id, title }: PaneSession): Named =>
  named(resolveSessionTitle({ cwd, id, title }));

export class PaneSubject {
  readonly #deps: PaneSubjectDeps;

  /** The session's panel, row and machines, from whichever store this tree set (pane-fleet.ts). */
  readonly fleet = paneFleet();

  readonly preview = $derived.by(() =>
    this.fleet.preview(this.#deps.instanceId())
  );

  readonly source = $derived(this.preview?.source);

  /** The panel stands on the artifact the person pressed, and the hub has not said its frame yet: the well waits, and nothing is asked of the preview's origin or told to the hub. */
  readonly opening = $derived(this.preview?.opening === true);

  /**
   * Why the hub knows what the panel shows can't be shown now (core
   * `PreviewUnavailable`: its machine away or paused, its workspace
   * retired, its version gone): the pane draws it and asks nothing of the
   * preview's origin, no address, no frame, no probe, until the hub's next
   * word on the panel says it can. Null while the hub knows nothing in its
   * way.
   */
  readonly unavailable = $derived(
    this.preview?.state === "open" ? (this.preview.unavailable ?? null) : null
  );

  readonly artifact = $derived(this.preview?.artifact);

  /**
   * Its page draws its own top beneath the head (core
   * `PreviewFrame.underHead`: a decision page): the frame runs to the card's
   * top from the moment it is made, and the page pads its own scroller by the
   * head's room. Any other page stands under the room.
   */
  readonly underHead = $derived(this.preview?.underHead === true);

  readonly owner = $derived.by(() =>
    this.fleet.session(this.#deps.instanceId())
  );

  /** The session's machine by its label, in both its forms; the unnamed words while it isn't known. */
  readonly ownerMachine = $derived.by((): Named => {
    const machine = this.fleet.machines.find(
      (one) => one.machineId === this.owner?.machineId
    );
    if (!machine) {
      return previewWords.unnamed.machine;
    }
    return named(machineLabel(machine.hostname));
  });

  /** The session by its title, in both its forms; the unnamed words while it isn't known. */
  readonly ownerName = $derived.by((): Named =>
    this.owner ? titleOf(this.owner) : previewWords.unnamed.session
  );

  /** The session that heard a send (core held-sends.ts), by its title now, else by what it was called as it heard it. */
  readonly nameOf = ({ id, name }: SentTo): Named => {
    const session = this.fleet.session(id);
    return session ? titleOf(session) : named(name);
  };

  readonly downPort = $derived(
    this.source && "port" in this.source ? this.source.port : null
  );

  /*
   * A sheet's stage (live components): the project's own dev toolchain
   * (Vite, Astro or Nuxt), which the
   * daemon runs in its workspace; or a workspace preview's server, the
   * command it names (`serve`), run the same way. Its state is in the doc:
   * starting, waking (from sleep) and a sheet's page compiling stand on the
   * loading cover; a sheet's compile errors on a card over the last render,
   * dimmed; a stage that didn't start or stopped, where the page would be.
   */
  readonly served = $derived(
    this.source && "port" in this.source && this.source.serve
      ? this.source
      : null
  );

  /**
   * A port preview made before every one recorded the command that starts
   * its server (core `PreviewSource.serve`): its session kept the server up
   * by hand, and nothing starts it again once it stops.
   */
  readonly unrecorded = $derived(
    this.artifact?.kind === "preview" &&
      !!this.source &&
      "port" in this.source &&
      !this.source.serve &&
      !this.source.stage
  );

  readonly isSheet = $derived(this.artifact?.kind === "component");

  /**
   * A design folder (core stage.ts `designOf`): a component artifact whose
   * pages the hub keeps and its stage serves, each page one state on the
   * design graph; null for any other artifact.
   */
  readonly design = $derived.by(() =>
    this.artifact && this.source
      ? designOf({ kind: this.artifact.kind, source: this.source })
      : null
  );

  /**
   * A page or a sheet draws in the dashboard's theme (the overlay's
   * `themed`): its frame's `color-scheme` is that theme too, so a page that
   * styles dark by `prefers-color-scheme` hears it. A preview is its own app.
   */
  readonly themedFrame = $derived(
    this.artifact?.kind === "page" || this.isSheet
  );

  readonly artifactId = $derived(this.artifact?.id);

  /*
   * A canvas stands on its stage (canvas/stage.svelte.ts), one iframe for it
   * wherever it is: the well holds a slot the stage stands over, so Dock and
   * Undock fly that same iframe between the composer and here.
   */
  readonly isCanvas = $derived(this.artifact?.kind === "canvas");

  /*
   * A browser (Projects spec §5.11, "The view") is its stream in the well
   * (BrowserView), its head's own control Take over, or Hand back while the
   * person holds it. It has no modes, comments or ink: what the person sees
   * there reaches no agent.
   */
  readonly isBrowser = $derived(this.artifact?.kind === "browser");
  constructor(deps: PaneSubjectDeps) {
    this.#deps = deps;
  }
}
