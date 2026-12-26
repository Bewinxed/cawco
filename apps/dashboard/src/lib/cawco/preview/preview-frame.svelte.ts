/**
 * The page's frame: its load, its hold while its tab is off screen, the proxy's down page and the way back, the lock's turn-away, what the hub is told of it, its thumbnail, and what is posted into it.
 */

import type { FramePlace, FrameSays } from "@cawco/core/page-wire";
import type { PreviewDown, ShownFailure } from "@cawco/core/preview/protocol";
import { PAGE_SILENT_MS } from "@cawco/core/preview/reach";
import { markedPlace } from "@cawco/core/preview/routes";
import { previewWords } from "@cawco/core/words/preview";
import { sheetWords } from "@cawco/core/words/sheet";
import { untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { hostOf } from "#lib/platform/lone-frame.svelte.js";
import { track } from "#lib/platform/track.js";
import { theme } from "#lib/theme.svelte.js";
import { artifactShown, keepThumbnail } from "../artifact-api";
import { artifactReached } from "../files/reached";
import { pageVisible } from "../page-visible.svelte";
import { afterPaint, warm } from "../workspace/warm.svelte";
import { artifactSyncPath } from "./artifact-doc";
import { FrameAgain, MACHINE_SILENT_MS } from "./frame-again.svelte";
import type { Down } from "./frame-down";
import { KeyedLoad } from "./keyed-load";
import { frameHand, holdOpen } from "./open-pages";
import type { PaneCanvas } from "./pane-canvas.svelte";
import type { PaneLayout } from "./pane-layout.svelte";
import type { PaneNotice } from "./pane-notice.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import { enterBeside, turnedAwayWords } from "./pass";
import type { PreviewReach } from "./preview-reach.svelte";
import { frameAhead } from "./tab-ahead";
import {
  previewError,
  previewErrorOf,
  previewPngTooLong,
  previewThumbnail,
} from "./wire";

const frameError = (message: string | null) =>
  message ? { message, again: "reload" as const } : null;
/**
 * How long the page has said ready and its frame's size has stood still
 * before its thumbnail is taken: its first paints and fonts land, and the
 * pane opening around it settles its width. Our call.
 */
const CAPTURE_AFTER_MS = 1000;
export interface PreviewFrameDeps {
  /** The hub alone gives the page: a page of the hub's, a design drawn from its build; no server of a machine's wakes for it. */
  readonly byHub: () => boolean;
  /** How much of the frame's top the pane's head covers, px (PageHead `covers`). */
  readonly headCovers: () => number;
  /** What stands in for the page draws first (LastDrawing `ahead`): no frame loads until it has. */
  readonly held: () => boolean;
  readonly inset: () => boolean;
  readonly instanceId: () => string;
  readonly onScreen: () => boolean;
  readonly paneCanvas: PaneCanvas;
  readonly paneLayout: PaneLayout;
  readonly paneNotice: PaneNotice;
  readonly paneSubject: PaneSubject;
  readonly previewReach: PreviewReach;
}
export class PreviewFrame {
  readonly #deps: PreviewFrameDeps;

  iframe = $state<HTMLIFrameElement>();

  connected = $state(false);

  /**
   * The current frame's page stands drawn: it said it is ready, greeted
   * (overlay `cawco:ready`), or the proxy's own page named a hop that failed,
   * or it said nothing within PAGE_SILENT_MS of its load. The cover lifts on
   * it (owner's pick on decision 2169e665 "cover": "As soon as the page
   * itself is drawn"), never on the frame's `load`, which waits for every
   * frame inside the page.
   */
  loaded = $state(false);

  reload = $state(0);

  /** How many entries in a row the page turned away (`cawco:locked`) without once saying it was ready. */
  refusedEntries = 0;

  /**
   * The frame that holds the lock's own page, on its way through the entry
   * ({@link turnedAway}): that page's load is none of the preview's, so its
   * silence is not counted ({@link loadedFrame}). Counted, a first preview
   * in a browser with no pass whose page took longer than PAGE_SILENT_MS
   * from the lock's load was said to its session as a page the panel
   * can't show, while it was still arriving.
   */
  #atLock: HTMLIFrameElement | null = null;

  /** The current load's wait for the page's first word ({@link loadedFrame}); the next load's takes its place. */
  #silence: ReturnType<typeof setTimeout> | undefined;

  /**
   * The frame's load: another artifact, another address (a Reload or Try
   * again of a page whose address is one load's: {@link loadAgain}), a
   * Reload, Try again, or the frame taken down and back (the hub's word, the
   * origin unreached). A new
   * revision is no new load: it reaches the page where it stands
   * ({@link PreviewReach.framePlace}).
   */
  readonly frameKey = $derived.by(
    () =>
      `${this.#deps.paneSubject.artifactId ?? ""}:${this.reload}:${this.#deps.previewReach.paneOrigin}:${this.#deps.previewReach.mark ?? ""}`
  );

  /**
   * The load whose page the frame holds drawn; null while the frame holds
   * nothing drawn: another artifact, a Reload or Try again drops it at once,
   * and so does the stage's cover as it waits (StageCover). One page, one document: a new
   * revision reaches the page in the frame where it stands, and a second
   * frame kept mounted to bridge a new load held a second whole copy of the
   * page, every element and animation of it, in the person's browser.
   */
  standing = $state<string | null>(null);

  /** No page yet: mounted off screen, it loads once its tab is first shown; the cover waits for that load. */
  unloaded = $state(false);

  /** The page said it is held (`cawco:held`). */
  pageHeld = $state(false);

  /**
   * Its conversation's tab reached for (warm.svelte.ts `reached`: the
   * pointer onto it or pressing it, the focus on it), whichever tab of its
   * group's slot holds it: read off the slot it is docked in (PaneLeaf's
   * `data-pane`).
   */
  readonly tabReached = $derived.by(() => {
    const docked = this.#deps.paneLayout.section
      ?.closest<HTMLElement>('[data-slot="pane"][data-pane]')
      ?.getAttribute("data-pane");
    return !!docked && warm.reached(docked);
  });

  /** The current frame's address: the place it opens on the pane's origin. */
  readonly src = $derived.by(
    () =>
      `${this.#deps.previewReach.paneOrigin}${markedPlace(this.#deps.previewReach.paneOrigin, this.#deps.previewReach.framePlace, this.#deps.previewReach.mark)}`
  );

  /** The frame's load (its key) and its address; none while it waits to be shown, or on what stands in for it. */
  readonly frame = $derived.by((): { key: string; src: string } | null =>
    this.unloaded || this.#deps.held()
      ? null
      : { key: this.frameKey, src: this.src }
  );

  /** The load the frame last navigated for, and the address it went to: a new load at the same address navigates it again ({@link frame}). */
  #navigated: { key: string; src: string } | null = null;

  /**
   * Try again after a frame failure: reload the frame, the failed one gone
   * at once. Pending until the reloaded page reaches an outcome: it says it
   * is ready (`letIn`), the proxy names a hop that is down (`heardDown`), it
   * loads and says nothing (`loadedFrame`), the page says an error, the
   * stage's time runs out (StageCover `neverDrawn`), or the frame is taken
   * down (the hub's word, the origin unreached).
   */
  retrying = $state(false);

  retry = () => {
    this.#again.afresh();
    this.retrying = true;
    this.refusedEntries = 0;
    this.standing = null;
    this.loadAgain();
  };

  /** The page loaded again, the page in the frame standing until it does: at another address, where each is one load's alone, else at its own. */
  loadAgain = () => {
    if (!this.#deps.previewReach.renew()) {
      this.reload += 1;
    }
  };

  /** The page loaded again where the hub serves it now, its address serving it no more. */
  loadElsewhere = () => {
    if (!this.#deps.previewReach.renew()) {
      this.#deps.previewReach.askAgain();
      this.reload += 1;
    }
  };

  /*
   * Nothing serves the page: the proxy answered with its own page, which
   * names the hop that did not answer (core `PreviewDown`). The pane draws
   * what happened over the well, in the kit's empty state, with Try again
   * (a reload of the frame) as its way back; it stands until a load serves
   * the page again.
   */
  proxyDown = $state<Down | null>(null);

  /**
   * What the hub knows keeps the page from being shown (pane-subject's
   * `unavailable`): no frame loads while it stands, and it goes as the
   * hub's next word on the panel says the page can be shown.
   */
  readonly hubDown = $derived.by(() => this.#deps.paneSubject.unavailable);

  /** The hub's word stands: no frame is asked for. */
  readonly hubHeld = $derived(this.hubDown !== null);

  /** The hop that keeps the page from being shown: the hub's word first, else the proxy's page in the frame. */
  readonly down = $derived.by(
    (): PreviewDown | null =>
      this.hubDown?.down ??
      (this.#again.coming ? null : (this.proxyDown?.down ?? null))
  );

  /** The hop the pane draws as down, with the hub's or the machine's own words for it: {@link down}, and a server's while the page loads again by itself (frame-again.svelte.ts). */
  readonly downShown = $derived.by(
    (): Down | null => this.hubDown ?? this.#again.down
  );

  /** The load on its way is the page's own way back, with no press. */
  readonly byItself = $derived.by(() => this.#again.byItself);

  /**
   * The frame has settled: its page is up, or the proxy's down page said
   * why it is not (`down`), a gone workspace's among them. What is the
   * hub's, not the page's (the pins and their threads, read from the pane's
   * own doc), waits on this and no more: under a version that can't come
   * back the person still reads and answers every reply in their threads.
   */
  readonly settled = $derived(this.connected || this.down !== null);

  /**
   * The page comes back by itself (frame-again.svelte.ts): from the proxy's
   * down page, and from a load that said nothing. A hop the hub said
   * ({@link hubDown}) asks nothing: no frame stands, and the hub's next word
   * on the panel loads it.
   */
  readonly #again: FrameAgain;

  /**
   * The page that last said it is ready: the frame's window it spoke from,
   * and its origin. Readiness is that window's alone: a new frame (each
   * load at a new revision is a new iframe, `frameKey`) holds the browser's
   * blank first document, on the dashboard's own origin, until its page
   * commits, and a frame holding another origin's page (the panel moving
   * to another artifact) holds the wrong one; the engine refuses a post
   * whose target origin is not the page's, and logs it. Nothing is posted
   * until the page in the current frame says ready; its ready says
   * everything again.
   */
  #readyPage: { origin: string; window: Window } | null = null;

  /** The pane's origin while the current frame's page there has said it is ready; else null. */
  readonly #readyOrigin = (): string | null => {
    const origin = this.#deps.previewReach.paneOrigin;
    const page = this.#readyPage;
    return origin &&
      page?.origin === origin &&
      page.window === this.iframe?.contentWindow
      ? origin
      : null;
  };

  /**
   * To the page, on its own origin alone, once the current frame's page
   * said it is ready (`hello`, the answer to it, goes at once). Sent as
   * plain data: a message built from the graph's state (a kept state, a
   * direction's args, a story's args) holds its proxies, which no frame
   * can be sent (`DataCloneError`).
   */
  post = (message: object, hello = false) => {
    const origin = hello
      ? this.#deps.previewReach.paneOrigin
      : this.#readyOrigin();
    if (origin) {
      this.iframe?.contentWindow?.postMessage($state.snapshot(message), origin);
    }
  };

  /*
   * This view's word to the hub that the artifact is on screen at the open
   * frame's revision, or why it could not be: the agent's artifact_create and
   * artifact_show answer `opened` from it (Projects spec §5.10). On screen is
   * a page whose overlay said it was ready, or a canvas whose stage stands in
   * this pane and said so, in a tab the person has in view. Could not be is
   * the proxy's own page naming the hop that failed, or a load whose page
   * never said a word ({@link notLoaded}). Said once per revision.
   */
  /** The frame that last finished loading, and whether it then said nothing. */
  loadedKey = $state<string | null>(null);

  silentKey = $state<string | null>(null);

  /** The frame whose page last said anything at all to the pane (its overlay, the proxy's down page, the lock's turn-away). */
  heardKey = $state<string | null>(null);

  /** The current frame's page has said something: its origin answered. A new frame's key alone leaves it as it was, so the reach probe waiting on it isn't asked again. */
  readonly arrived = $derived(this.heardKey === this.frameKey);

  /**
   * The frame finished loading and its page never said a word: no overlay
   * answered in PAGE_SILENT_MS and no proxy's page named a hop, though the
   * proxy puts one or the other in every page it serves. So the browser
   * drew its own error page (a connection closed with no answer, a refused
   * one) or the answer was no page at all: said where the page would be,
   * with Try again, never Chromium's grey page left standing.
   */
  readonly notLoaded = $derived.by(
    () => (this.#silent || this.#again.silent) && !this.#again.coming
  );

  /** The frame said it loaded, and its page said no word: read off what was heard alone, since {@link down} waits on what comes of it. */
  readonly #silent = $derived(
    !this.unloaded &&
      this.silentKey === this.frameKey &&
      this.heardKey !== this.frameKey &&
      !this.connected &&
      !(this.hubDown || this.proxyDown)
  );

  saidFor: string | null = null;

  /** A page's `cawco.pickPlace()` waiting on the person: the request it answers. */
  picking = $state<{ id: number | string } | null>(null);

  /** The place picked goes back to the page, which keeps it in its state. */
  pickedPlace = (place: {
    label: string;
    machineId: string;
    path: string;
  }): Promise<void> => {
    const asked = this.picking;
    this.picking = null;
    if (asked) {
      this.post({ jsonrpc: "2.0", id: asked.id, result: place });
    }
    return Promise.resolve();
  };

  cancelPick = () => {
    const asked = this.picking;
    this.picking = null;
    if (asked) {
      this.post({ jsonrpc: "2.0", id: asked.id, result: null });
    }
  };

  /**
   * Where the frame stands in the well: in the design graph's stage, below
   * the floating head, or beneath it (PageHead). The pins' room takes that box, so a place the page says is a
   * place on the page.
   */
  frameBox = $state<{ h: number; w: number; x: number; y: number } | null>(
    null
  );

  /** Reload: a canvas's stage frame from its address, any other page by a new frame, the old one gone at once. */
  reloadPage = () => {
    if (this.#deps.paneSubject.isCanvas && this.#deps.paneCanvas.stage?.frame) {
      this.#deps.paneCanvas.stage.frame.src = this.#deps.paneCanvas.stage.src;
    } else {
      this.#again.afresh();
      this.standing = null;
      this.loadAgain();
    }
  };
  constructor(deps: PreviewFrameDeps) {
    this.#deps = deps;
    this.unloaded = untrack(() => !this.#deps.onScreen());
    // Another artifact in the panel: nothing the frame held of the last one
    // counts for it, before anything is drawn from it. Left standing, the
    // last page's `loaded` kept the cover down over the new one's load.
    $effect.pre(() => {
      track(this.#deps.paneSubject.artifactId);
      untrack(() => {
        this.standing = null;
        this.loaded = false;
        this.connected = false;
        this.retrying = false;
        this.refusedEntries = 0;
        this.#deps.paneNotice.say(null);
      });
    });
    // A new load (a revision, a Reload) at the address the frame already
    // holds navigates it again: the address alone changed, the frame's own
    // `src` navigates it.
    $effect(() => {
      const { frame, iframe } = this;
      untrack(() => {
        if (!(frame && iframe)) {
          this.#navigated = frame;
          return;
        }
        const was = this.#navigated;
        this.#navigated = frame;
        if (was && was.key !== frame.key && was.src === frame.src) {
          iframe.src = frame.src;
        }
      });
    });
    $effect(() => {
      if (this.#deps.paneSubject.isCanvas) {
        return;
      }
      if (!this.#deps.onScreen()) {
        untrack(() => this.post({ type: "cawco:hold" }));
        return;
      }
      untrack(() => this.post({ type: "cawco:release" }));
      if (untrack(() => this.unloaded)) {
        return afterPaint(() => {
          this.unloaded = false;
        });
      }
    });
    /*
     * Off screen and reached for, the page is let go in the reach's own task,
     * well before the switch's frame: posted from the switch, its release
     * raced that frame on WebKit and lost, and the page's first frame came a
     * frame later, 112-134ms after the press (warm.svelte.ts). Its tab chosen,
     * the switch's own release is a second one, which the page keeps as a
     * no-op (the overlay's `holdPage`). The reach over with its tab still off
     * screen, it is held again.
     */
    $effect(() => {
      if (this.#deps.paneSubject.isCanvas || this.#deps.onScreen()) {
        return;
      }
      const message = this.tabReached ? "cawco:release" : "cawco:hold";
      untrack(() => this.post({ type: message }));
    });
    this.#again = new FrameAgain({
      awaits: () =>
        this.frame &&
        this.iframe &&
        !(
          this.arrived ||
          this.connected ||
          this.hubHeld ||
          this.#deps.paneSubject.isCanvas
        )
          ? this.frameKey
          : null,
      hop: () =>
        this.proxyDown ?? (this.#silent ? { down: "silent" as const } : null),
      load: (elsewhere) => {
        if (elsewhere) {
          this.loadElsewhere();
        } else {
          this.loadAgain();
        }
      },
      origin: () => this.#deps.previewReach.paneOrigin || null,
      seen: () => !this.hubHeld && this.#deps.onScreen(),
      silentMs: () => (this.#deps.byHub() ? undefined : MACHINE_SILENT_MS),
      stands: () => this.connected,
    });
    $effect.pre(() => {
      track(this.#deps.paneSubject.artifactId);
      this.#again.afresh();
    });
    // Its down page stands for the page, or what the browser drew of none, once no load of it is on its way.
    $effect(() => {
      if ((this.proxyDown && !this.#again.coming) || this.notLoaded) {
        untrack(() => this.#shown());
      }
    });
    // The hub's word that it can't be shown takes the frame down, and its
    // word that it can loads it afresh: either way a new load.
    $effect(() => {
      if (this.hubHeld) {
        untrack(() => {
          this.standing = null;
          this.retrying = false;
          this.reload += 1;
        });
      }
    });
    // This tab not reaching the origin takes the frame down (the pane says
    // what failed in its place), as the hub's word does: the frame made once
    // the origin answers is a new load, and the one it replaced holds no
    // paint to stand on. Bumped as it goes, not as it comes back: a bump on
    // the way back first made the old key's frame afresh, then the new one
    // beside it, two loads of the page at once.
    $effect(() => {
      if (this.#deps.previewReach.unreached) {
        untrack(() => {
          this.standing = null;
          this.retrying = false;
          this.reload += 1;
        });
      }
    });
    $effect(() => {
      if (this.frameKey) {
        this.connected = false;
        this.loaded = false;
        this.pageHeld = false;
        clearTimeout(this.#silence);
        // A new load says again whether it is served.
        this.proxyDown = null;
        // A pick the old page asked for has no page left to answer.
        this.picking = null;
      }
    });
    // While its page stands ready here, a Send the dashboard makes elsewhere
    // (the head's, a Needs you row's) carries what this page shows
    // (open-pages.ts).
    $effect(() => {
      const id = this.connected
        ? this.#deps.paneSubject.artifact?.id
        : undefined;
      if (!id) {
        return;
      }
      return holdOpen(
        id,
        frameHand(() => this.iframe, this.#readyOrigin)
      );
    });
    $effect(() => this.#tellHub());
    /*
     * The thumbnail, on demand: taken once per revision, when the transcript
     * card that shows it is on screen (ToolGroup sets `thumbnailWanted`) and
     * the page stands in view, loaded and not held. A page nobody's card shows
     * is never drawn for one; a whole-page capture costs the page 80-150 ms.
     * The page is drawn at its frame's width, so a frame still resizing (the
     * pane opening) is waited for: a capture taken mid-open drew the page at
     * 467, 422 and 479 px on three walks.
     */
    $effect(() => {
      const record = this.#deps.paneSubject.preview;
      const frame = this.iframe;
      if (!(
        frame &&
        record?.thumbnailWanted &&
        record.thumbnailRevision !== record.revision &&
        this.#deps.onScreen() &&
        this.connected &&
        !this.pageHeld
      )) {
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      // Its first report is the frame's size now: every report starts the wait again.
      const settled = frameObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(
          () => this.post({ type: "cawco:capture" }),
          CAPTURE_AFTER_MS
        );
      });
      settled.observe(frame);
      return () => {
        clearTimeout(timer);
        settled.disconnect();
      };
    });
    // The dashboard's theme turning tells the page: a page artifact draws in it
    // (the overlay), never in the OS's; a preview is its own app and keeps its
    // own. Only a page that said ready hears it: one still loading takes the
    // theme from its hello.
    $effect(() => {
      const scheme = theme.resolved;
      untrack(() => {
        if (this.connected) {
          this.post({ type: "cawco:theme", theme: scheme } satisfies FrameSays);
        }
      });
    });
    $effect(() => {
      const frameNode = this.iframe;
      const wellNode = this.#deps.paneLayout.well;
      if (!(frameNode && wellNode)) {
        this.frameBox = null;
        return;
      }
      const measure = () => {
        const box = frameNode.getBoundingClientRect();
        const origin = wellNode.getBoundingClientRect();
        this.frameBox = {
          x: box.left - origin.left,
          y: box.top - origin.top,
          w: box.width,
          h: box.height,
        };
      };
      const watch = frameObserver(measure);
      watch.observe(frameNode);
      watch.observe(wellNode);
      measure();
      // The frame moves beneath the head by a transition (PageHead `raised`): read again where it comes to rest.
      const host = hostOf(frameNode);
      host.addEventListener("transitionend", measure);
      return () => {
        watch.disconnect();
        host.removeEventListener("transitionend", measure);
      };
    });
  }

  /** The current load's page stands drawn ({@link loaded}): the cover lifts. */
  #shown() {
    this.loaded = true;
    this.standing = this.frameKey;
  }

  /**
   * The frame an artifact's own tab started ahead of this pane
   * (tab-ahead.ts), where it holds the address `src`; undefined where there
   * is none. One at another place has had its load's address, so it goes,
   * and the frame made in its stead takes another ({@link PreviewReach.heldBy}).
   */
  takeAhead(src: string): ReturnType<typeof frameAhead> {
    const id = this.#deps.paneSubject.artifactId;
    const ahead = id === undefined ? undefined : frameAhead(id);
    if (!ahead || ahead.src === src) {
      return ahead;
    }
    this.#deps.previewReach.heldBy(ahead.node.contentWindow);
    ahead.host.remove();
    return undefined;
  }

  /** The frame's document loaded: the page is greeted. */
  loadedHere = () => {
    this.loadedFrame(this.frameKey);
    this.announce();
  };

  /**
   * The frame was made: one made afresh (moved into another box, the
   * design graph's stage or out of it) holds no paint of the page yet, so
   * it is shown once its page is drawn. One in place of another (`again`)
   * stands over that one's page until its own is in.
   */
  made(again: boolean) {
    if (!again) {
      this.standing = null;
    }
    this.#navigated = this.frame;
    this.#deps.previewReach.heldBy(this.iframe?.contentWindow ?? null);
    this.#taking();
  }

  /**
   * The page turned the frame away (`cawco:locked`: no pass yet, or the one
   * it held ran out or was revoked): the browser is entered beside it with a
   * ticket the hub gives now, and the page loads again, once in a row
   * (pass.ts `enterBeside`). An entry the hub won't give is the failure band,
   * with Try again.
   */
  async turnedAway() {
    const origin = this.#deps.previewReach.paneOrigin;
    const frame = this.iframe;
    if (!(origin && frame)) {
      return;
    }
    this.refusedEntries += 1;
    if (this.refusedEntries > 1) {
      this.#deps.paneNotice.say({
        message: turnedAwayWords(origin),
        again: "reload",
      });
      return;
    }
    this.#atLock = frame;
    const refused = await enterBeside(origin);
    if (frame !== this.iframe) {
      return;
    }
    this.#atLock = null;
    if (refused !== null) {
      this.#deps.paneNotice.say({
        message: previewWords.passRefused(refused),
        again: "reload",
      });
      // The lock's page is all this load comes to: its silence is counted now.
      this.loadedFrame(this.frameKey);
      return;
    }
    clearTimeout(this.#silence);
    this.loadAgain();
  }

  /** The proxy's page says which hop failed (`cawco:down`, frame-down.ts): the pane cannot read a preview origin's document. */
  heardDown(said: Down) {
    this.proxyDown = said;
    this.retrying = false;
  }

  loadedFrame(key: string) {
    this.#deps.previewReach.heldBy(this.iframe?.contentWindow ?? null);
    this.#taking();
    if (this.#atLock === this.iframe) {
      return;
    }
    this.loadedKey = key;
    this.silentKey = null;
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => {
      if (
        key === this.frameKey &&
        this.loadedKey === key &&
        !this.connected &&
        !this.down
      ) {
        this.silentKey = key;
        // A Try again that loaded nothing again is over: its state says so.
        this.retrying = false;
      }
    }, PAGE_SILENT_MS);
  }

  /**
   * The hub's show waits on this frame while it takes the page in: told as
   * the current frame mounts and at each of its load events, until its
   * word on the revision is said ({@link #tellHub}). A word unheard is let
   * be: the next load says it again, and the show's own quiet ends it.
   */
  #taking() {
    const told = this.#toTell();
    if (!told) {
      return;
    }
    const { id, revision } = told;
    artifactShown(this.#deps.instanceId(), id, {
      revision,
      taking: true,
    }).catch(() => undefined);
  }

  /** The artifact and the open frame's revision the hub is owed a word on, while this tab is seen and has not said it; none otherwise. */
  #toTell(): { id: string; revision: string } | undefined {
    const revision =
      this.#deps.paneSubject.preview?.state === "open" &&
      !this.#deps.paneSubject.opening
        ? this.#deps.paneSubject.preview.revision
        : undefined;
    const id = this.#deps.paneSubject.artifact?.id;
    return revision && id && pageVisible.current && this.saidFor !== revision
      ? { id, revision }
      : undefined;
  }

  #tellHub() {
    const told = this.#toTell();
    if (!told) {
      return;
    }
    const { id, revision } = told;
    const current = this.loadedKey === this.frameKey;
    let word: { ok: true } | { ok: false; error: ShownFailure } | null = null;
    if (this.hubDown) {
      // The hub's own word: no frame was asked for.
      word = { ok: false, error: this.hubDown.down };
    } else if (this.#deps.paneSubject.isCanvas) {
      word =
        this.#deps.paneCanvas.stage?.connected &&
        this.#deps.paneCanvas.stage.at === "panel"
          ? { ok: true }
          : null;
    } else if (this.#again.coming) {
      // It loads again by itself: what comes of that is the word.
      return;
    } else if (current && this.down) {
      word = { ok: false, error: this.down };
    } else if (current && this.connected) {
      word = { ok: true };
    } else if (this.notLoaded) {
      // A page that has spoken and isn't ready yet (a design graph of many
      // stories, still mounting) is on its way: its ready is the word.
      word = { ok: false, error: "page" };
    }
    if (!word) {
      return;
    }
    this.saidFor = revision;
    const sawIt = word.ok;
    artifactShown(this.#deps.instanceId(), id, { revision, ...word }).then(
      () => {
        // On screen and heard: it reached the person, and Files lists it.
        if (sawIt) {
          artifactReached(this.#deps.instanceId(), id);
        }
      },
      () => {
        // Unheard: the next change of state says it again.
        this.saidFor = null;
      }
    );
  }

  /**
   * Where the pane stands its page (core `FramePlace`): its head names the
   * page by its title, so a page that says it too (a decision page's own
   * title) leaves it out (overlay `data-cawco-headed`); it draws no
   * scrollbar beside the page, so the page's own is left undrawn (overlay
   * `data-cawco-bare-scroll`), as its rail's is; and how much of the frame's
   * top the head covers, px, which a page takes over its content
   * (overlay `takeHeadRoom`). Said in the frame's name, which the page reads before its
   * first paint (core `framePlaceName`), and in the hello.
   */
  readonly place = $derived.by((): FramePlace => {
    const inset = this.#deps.inset();
    return {
      headed: !inset,
      bareScroll: !inset,
      headRoom: inset ? 0 : this.#deps.headCovers(),
    };
  });

  /** Tells the page which artifact it is, where its doc is synced, the dashboard's theme, and where it stands. */
  announce() {
    this.connected = false;
    this.post(
      {
        type: "cawco:hello",
        theme: theme.resolved,
        ...this.place,
        ...(this.#deps.paneSubject.artifact
          ? {
              artifact: {
                id: this.#deps.paneSubject.artifact.id,
                kind: this.#deps.paneSubject.artifact.kind,
                name: this.#deps.paneSubject.artifact.name,
                title: this.#deps.paneSubject.artifact.title,
              },
              sync: artifactSyncPath(this.#deps.paneSubject.artifact.id),
              writesCards: !this.#deps.inset(),
            }
          : {}),
      } satisfies FrameSays,
      true
    );
  }

  /** The page said something to the pane: its overlay, the proxy's down page, the lock's turn-away. */
  heard() {
    this.heardKey = this.frameKey;
  }

  /** A second ask replaces one still open: the page asked again. */
  askedPick(id: number | string) {
    this.cancelPick();
    this.picking = { id };
  }

  /** The page answers: whatever the proxy said of an earlier load is over. */
  answered() {
    this.proxyDown = null;
  }

  readonly #keyed = new KeyedLoad();

  /** Whether the page said ready with no key of its load's, and is loaded again for one (keyed-load.ts). */
  lacksKey(ready: Record<string, unknown>): boolean {
    const { previewReach, paneSubject } = this.#deps;
    if (
      paneSubject.artifact?.kind !== "page" ||
      !previewReach.mark ||
      !this.#keyed.lacks(ready, previewReach.framePlace)
    ) {
      return false;
    }
    this.loadAgain();
    return true;
  }

  /** The current frame's page said it is ready, from `origin`. */
  ready(origin: string) {
    const from = this.iframe?.contentWindow;
    this.#readyPage = from ? { origin, window: from } : null;
    this.connected = true;
    this.#shown();
  }

  /** The page was let in. */
  letIn() {
    // It was let in: a later turn-away is a pass lost since, which a new entry answers.
    this.refusedEntries = 0;
    // The frame Try again reloaded answered: what it was tried for is over.
    this.retrying = false;
  }

  /** The page said whether it is held (`cawco:held`). */
  heardHeld(message: Record<string, unknown>) {
    this.pageHeld = message.held === true;
  }

  /** The page took its thumbnail (`cawco:captured`), or said why not. */
  heardCaptured(message: Record<string, unknown>) {
    const { preview } = this.#deps.paneSubject;
    // The scheme the page shows; a page drawn in both is drawn in the other by the hub (artifacts `keepThumbnail`).
    const shot = previewThumbnail(message);
    if (shot && preview) {
      preview.thumbnail = shot;
      preview.thumbnailRevision = preview.revision;
      preview.thumbnailWanted = false;
      // The hub keeps it as the artifact's latest picture: Files' cards
      // draw it, whichever panel took it: its own or its delegation
      // tree's (the hub keeps it as the artifact's session's). A canvas
      // keeps its own.
      if (preview.artifact.kind !== "canvas") {
        keepThumbnail(this.#deps.instanceId(), preview.artifact.id, shot).catch(
          (error: unknown) => {
            console.error("The page's thumbnail was not kept", error);
          }
        );
      }
    }
    this.#deps.paneNotice.say(
      previewPngTooLong(message.png)
        ? { message: sheetWords.pictureTooLarge, again: null }
        : frameError(previewError(message.error))
    );
    this.retrying = false;
  }

  /** The page's own error (`cawco:error`). */
  heardError(message: Record<string, unknown>) {
    const said = previewError(message.message);
    const of = previewErrorOf(message.of);
    if (said) {
      // A send the page made itself goes again from its own button; a
      // field's problem is the page's to show under the field.
      this.#deps.paneNotice.say({ message: said, again: of ? null : "reload" });
    }
    this.retrying = false;
  }
}
