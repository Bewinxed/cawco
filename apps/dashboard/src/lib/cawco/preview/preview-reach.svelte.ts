/**
 * Whether this tab reaches the preview's origin: where the hub says an unnamed frame is served, the origin the page runs on, where a show starts, and the probe that waits out an origin that does not answer.
 */
import { type BackoffPolicy, backoffStep } from "@cawco/core/backoff";
import { probePreview, unreachedOf } from "@cawco/core/preview/reach";
import {
  type ArtifactAddress,
  type PreviewSettings,
  previewRoute,
  projectPagePlace,
} from "@cawco/core/preview/routes";
import {
  previewsNeedWords,
  previewUnreachedWords,
} from "@cawco/core/words/preview-reach";
import { untrack } from "svelte";
import { z } from "zod";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { framesStandAlone } from "#lib/platform/lone-frame.svelte.js";
import { readJson, writeJson } from "#lib/platform/storage.js";
import { track } from "#lib/platform/track.js";
import { pageVisible } from "../page-visible.svelte";
import { hubReach } from "./hub-reach";
import { artifactAddress, untilOpen } from "./page-source";
import type { PaneGraph } from "./pane-graph.svelte";
import type { PaneSubject } from "./pane-subject.svelte";

/**
 * The preview's own origin, never the dashboard's, picked by where this
 * tab reached the dashboard (core `previewRoute`): host mode's name when
 * under the pattern's domain, else its port on this tab's host. The page
 * runs at its root as on its own server.
 */
/** The frame names an origin of its own: a port, or host mode's name. */
const namesOrigin = (address: { origin?: string; port?: number }): boolean =>
  address.port !== undefined || !!address.origin;
/**
 * Whether the pane takes the origin the frame names: never for a page or a
 * preview, which it asks the hub where to load (hub server.ts
 * `artifactAddress`): an HTML page and a folder preview, whose own script
 * runs in them, on an origin of that load's own, which no other frame of
 * the same page in this tab shares (core page-writes.ts).
 */
const takesNamed = (frame: {
  artifact: { kind: string };
  origin?: string;
  port?: number;
}): boolean =>
  namesOrigin(frame) &&
  frame.artifact.kind !== "page" &&
  frame.artifact.kind !== "preview";
/**
 * An origin that failed, probed again while it is on screen: from 2 s,
 * doubling to 30 s, twenty times in a row (about ten minutes); then only
 * its tab coming back into view probes it, the pane still saying what
 * failed. Our calls.
 */
const PROBES: BackoffPolicy = {
  firstMs: 2000,
  mostMs: 30_000,
  giveUp: { afterTries: 20 },
};
/**
 * How long a frame has to say anything before its origin is probed, to word
 * why it hasn't: the frame's own load is the probe, and nothing waits on
 * this one. The brief's "about 2 s" (tsk-396).
 */
const PROBE_AFTER_MS = 2000;
export interface PreviewReachDeps {
  /** The current frame's page has said something (its overlay, the proxy's down page, the lock's turn-away): its origin answered. */
  readonly arrived: () => boolean;
  readonly instanceId: () => string;
  readonly onScreen: () => boolean;
  /** Which page of a design graph the pane frames; made after this. */
  readonly paneGraph: () => PaneGraph;
  readonly paneSubject: PaneSubject;
}
export class PreviewReach {
  readonly #deps: PreviewReachDeps;

  /**
   * What the hub said when this pane asked where its open frame is served:
   * a page or a preview, each load of which it asks ({@link takesNamed}),
   * or a frame naming no origin (the hub opened none for it as it told the
   * frame: every preview port was in use): the address it opened then, or
   * its refusal in its own words (page-source.ts `artifactAddress`), said
   * over the well with Try again, and gone by itself once a port is free
   * ({@link untilOpen}).
   */
  hubSaid = $state<
    | { id: string; address: ArtifactAddress }
    | { id: string; problem: string }
    | null
  >(null);

  /** Stands for the load the pane's page has now: another each time the hub names an address for it ({@link hubSaid}). */
  get load(): object | null {
    return this.hubSaid;
  }

  /** Try again's presses: each asks the hub again. */
  addressTries = $state(0);

  addressAsking = $state(false);

  /**
   * The pane has been on screen: its frame loads from then on, hidden again
   * or not, and only then is its address asked for. A full range takes back
   * first the one no page stands on (hub preview-ports.ts `reclaimOne`), so
   * one asked for by a pane not shown yet (a project's Preview behind its
   * Assistant) could be gone by its first show.
   */
  #seen = $state(false);

  readonly unnamedId = $derived.by(() =>
    this.#deps.paneSubject.preview?.state === "open" &&
    !this.#deps.paneSubject.opening &&
    !this.#deps.paneSubject.unavailable &&
    this.#deps.paneSubject.preview.artifact.kind !== "browser" &&
    !takesNamed(this.#deps.paneSubject.preview)
      ? this.#deps.paneSubject.preview.artifact.id
      : null
  );

  /** The address the hub named for this frame; null while it names none. */
  readonly #named = $derived(
    this.hubSaid &&
      "address" in this.hubSaid &&
      this.hubSaid.id === this.unnamedId
      ? this.hubSaid.address
      : null
  );

  /** The key of a folder preview's files as the hub named this load's address: another in the doc is files that moved since. */
  readonly filesAt = $derived(this.#named?.folderKey ?? null);

  /** What makes this frame's load the person's, one load alone (hub preview-access.ts); undefined where the hub gave none. */
  readonly mark = $derived(this.#named?.mark);

  /** The window this load's address, its origin and mark, stands in: another is the frame made again. */
  #heldBy: { at: string; window: Window | null } | null = null;

  /**
   * Another address for the page's next load, where each is one load's
   * alone (core page-writes.ts): its key is handed out once at each, and a
   * window the page opened reaches none but the one it stood at; or another
   * mark at the same address ({@link mark}). False where the page keeps one
   * address and no mark, which a load goes to again.
   */
  renew = (): boolean => {
    if (!(this.#named?.once || this.mark)) {
      return false;
    }
    this.askAgain();
    return true;
  };

  /** The page's address asked of the hub again, whether or not it is one load's: it serves the page there no more. */
  askAgain = (): void => {
    if (!this.addressAsking) {
      this.addressTries += 1;
    }
  };

  /** The pane's frame holds `window`, as it was made or as it loaded: another than this address was first loaded in (the frame made again, or moved in the page, which loads it again) has had its key, so the page takes another address. */
  heldBy(window: Window | null): void {
    const at = `${this.paneOrigin} ${this.mark ?? ""}`;
    if (this.#heldBy?.at !== at) {
      this.#heldBy = { at, window };
    } else if (this.#heldBy.window !== window) {
      this.renew();
    }
  }

  /** The hub's refusal for this pane's frame, while it names no origin. */
  readonly unopened = $derived(
    this.hubSaid &&
      "problem" in this.hubSaid &&
      this.hubSaid.id === this.unnamedId
      ? this.hubSaid.problem
      : null
  );

  // A browser is drawn here from its stream (BrowserView), never framed
  // from an origin; one the hub says can't be shown is framed from none.
  readonly route = $derived.by(() => {
    if (
      !this.#deps.paneSubject.preview ||
      this.#deps.paneSubject.unavailable ||
      this.#deps.paneSubject.preview.artifact.kind === "browser"
    ) {
      return null;
    }
    if (takesNamed(this.#deps.paneSubject.preview)) {
      return previewRoute(this.#deps.paneSubject.preview, location);
    }
    return this.#named && previewRoute(this.#named, location);
  });

  readonly paneOrigin = $derived(this.route?.origin ?? "");

  /**
   * Where the reader had gone inside this show, kept per session so a reload
   * of the tab (by hand, or by itself once idle: reload.svelte.ts) opens the
   * preview there again. A new show (another revision) starts at its root. A
   * design graph's page has nowhere to go inside: its address is the design
   * itself, its states files and its agent's spec, so one kept was the design
   * as it stood then, and the graph beside it, reading today's, asked that
   * page for states it had never heard of.
   */
  readonly keepKey = $derived.by(
    () => `cawco-preview-at:${this.#deps.instanceId()}`
  );

  keptAt = (): string | null => {
    if (this.#deps.paneSubject.isSheet) {
      return null;
    }
    const kept = readJson(
      this.keepKey,
      z
        .object({
          at: z.unknown().optional(),
          revision: z.unknown().optional(),
        })
        .nullable(),
      null
    );
    return kept?.revision === this.#deps.paneSubject.preview?.revision &&
      typeof kept?.at === "string" &&
      kept.at.startsWith("/")
      ? kept.at
      : null;
  };

  /**
   * Where a show starts: a page at its own place on the origin that serves
   * it (core `projectPagePlace`: its project's, else its session's), which
   * holds that page whatever the session's panel shows, so an artifact's
   * own tab never loads another; else, on a machine artifact's own origin,
   * the page the agent named (`path`), else the root.
   */
  readonly startAt = $derived.by(() => {
    if (
      this.#deps.paneSubject.preview?.project ||
      this.#deps.paneSubject.preview?.artifact.kind === "page"
    ) {
      return projectPagePlace(this.#deps.paneSubject.preview.artifact.id);
    }
    const place =
      (this.#deps.paneSubject.source && "path" in this.#deps.paneSubject.source
        ? this.#deps.paneSubject.source.path
        : undefined) ?? "/";
    return this.#deps.paneSubject.isSheet
      ? this.#deps.paneGraph().at(place)
      : place;
  });

  /**
   * The place the frame opens, a path on the preview's origin: the start
   * page, or where the reader was; read as the origin or the start page
   * changes, so neither their going on inside it nor a new revision reloads
   * the frame. A new revision reaches the page where it stands: a page
   * morphs to it (overlay morph.ts), a component's stage takes its files by
   * its dev server's hot update, a preview is its own live app.
   */
  readonly framePlace = $derived.by(() => {
    if (!this.paneOrigin) {
      return this.startAt;
    }
    return untrack(this.keptAt) ?? this.startAt;
  });

  /**
   * Host mode's route, its names under the pattern's domain; else the
   * preview's port on this tab's host. Either route is locked to the
   * browser's pass (hub preview-access.ts), which the frame's own load
   * carries, and loads the place straight.
   */
  readonly byHost = $derived(!!this.route?.byHost);

  /**
   * Whether this tab reaches the preview's origin (its `/__cawco/ping`,
   * which answers any page with no credentials, and with the hub's words,
   * still a 200, when the session's machine listener doesn't answer the hub:
   * core `PreviewPingDown`). Asked only of a frame whose page has said
   * nothing {@link PROBE_AFTER_MS} after it began loading: the frame loads at
   * once, and gates on nothing. Unreached, the pane says what failed by its
   * own cause (core preview-reach.ts: offline, refused at once, no answer in
   * time, answered without its CORS header, the hub's word that it is down,
   * another answerer's status, and whether the hub itself reaches the
   * origin), the fix, and probes again by itself ({@link PROBES}, and at
   * once when its tab is back in view) until one answers. No frame stands
   * meanwhile (the pane draws what failed in its place), so the one made
   * once it answers is the page's load (PreviewFrame takes the old one down
   * as the origin goes unreached).
   */
  reached = $state<
    | { origin: string; ok: true }
    | { origin: string; ok: false; said: string; tries: number }
    | null
  >(null);

  /** Each one probes the origin again: Try again's press, the backoff's timer, the tab back in view. */
  probe = $state(0);

  probing = $state(false);

  seenBefore = true;

  readonly unreachedBy = $derived(
    this.reached && !this.reached.ok && this.reached.origin === this.paneOrigin
      ? this.reached
      : null
  );

  readonly unreached = $derived.by(
    () => !!this.paneOrigin && !!this.unreachedBy && !this.#deps.arrived()
  );

  /** What previews need to be reached from this tab, by the route it took (core `previewsNeedWords`); the hub's port range read once. */
  portsRead: Promise<PreviewSettings | null> | null = null;
  constructor(deps: PreviewReachDeps) {
    this.#deps = deps;
    $effect.pre(() => {
      if (this.#deps.onScreen()) {
        this.#seen = true;
      }
    });
    $effect(() => {
      const id = this.unnamedId;
      track(this.addressTries);
      if (!id) {
        this.hubSaid = null;
        return;
      }
      if (!this.#seen) {
        return;
      }
      this.addressAsking = true;
      return untilOpen(
        () => artifactAddress(id, { alone: framesStandAlone() }),
        (found) => {
          this.hubSaid = { id, ...found };
          this.addressAsking = false;
        },
        this.#deps.onScreen
      );
    });
    $effect(() => {
      const origin = this.paneOrigin;
      track(this.probe);
      if (!origin || this.#deps.arrived()) {
        return;
      }
      let live = true;
      // A probe asked again (Try again, the backoff, the tab back in view)
      // goes at once; a frame just loading has its while first.
      const again = untrack(() => this.reached?.origin === origin);
      const timer = setTimeout(
        () => {
          this.probing = true;
          this.unreachedWords(origin).then((said) => {
            if (!live) {
              return;
            }
            this.probing = false;
            const was = untrack(() => this.reached);
            const failedBefore = was?.origin === origin && !was.ok;
            this.reached = said
              ? {
                  origin,
                  ok: false,
                  said,
                  tries: failedBefore ? was.tries + 1 : 1,
                }
              : { origin, ok: true };
          });
        },
        again ? 0 : PROBE_AFTER_MS
      );
      return () => {
        live = false;
        clearTimeout(timer);
        this.probing = false;
      };
    });
    $effect(() => {
      const failed = this.reached;
      const seen = pageVisible.current && this.#deps.onScreen();
      const back = seen && !this.seenBefore;
      this.seenBefore = seen;
      if (!(
        seen &&
        failed &&
        !failed.ok &&
        failed.origin === this.paneOrigin
      )) {
        return;
      }
      if (back) {
        untrack(() => {
          this.probe += 1;
        });
        return;
      }
      const step = backoffStep(PROBES, failed.tries, 0);
      if (step.kind === "gave-up") {
        return;
      }
      const timer = setTimeout(() => {
        this.probe += 1;
      }, step.ms);
      return () => clearTimeout(timer);
    });
  }

  /** `at` is the page's own place on its origin (the overlay's `url`). */
  keepAt(at: URL): void {
    const place = `${at.pathname}${at.search}${at.hash}`;
    if (
      !(this.paneOrigin && this.#deps.paneSubject.preview) ||
      this.#deps.paneSubject.isSheet
    ) {
      return;
    }
    writeJson(this.keepKey, {
      revision: this.#deps.paneSubject.preview.revision,
      at: place,
    });
  }

  /** Why this tab can't reach `origin`, or null once it does. */
  async unreachedWords(origin: string): Promise<string | null> {
    // The preview's own server down is the origin reached (core
    // `unreachedOf`): its load gets the proxy's page naming the hop
    // (`heardDown`), so the pane draws that hop's down state and tells the
    // hub (`artifactShown`).
    const failed = unreachedOf(await probePreview(origin, hubReach));
    return failed
      ? previewUnreachedWords(
          new URL(origin).host,
          failed,
          await this.previewsNeed(origin)
        )
      : null;
  }

  async previewsNeed(origin: string): Promise<string> {
    if (this.byHost) {
      return previewsNeedWords({ byHost: true, host: new URL(origin).host });
    }
    this.portsRead ??= hubData(hub.api["preview-settings"].get()).catch(
      () => null
    );
    const settings = await this.portsRead;
    return previewsNeedWords({
      byHost: false,
      hostname: location.hostname,
      ports: settings?.ports ?? null,
      hostMode: settings?.mode === "host",
    });
  }
}
