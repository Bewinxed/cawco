/**
 * The artifact's live document as this pane holds it: its pins beside the page's own, the writes the hub refused, and the state of the links to the hub.
 */

import { type Unplaced, unplacedOf } from "@cawco/core/comments/made-view";
import {
  keepAside,
  type Pin,
  pinHeld,
  type RefusedReplies,
  type RefusedWrites,
  withKeptReplies,
} from "@cawco/core/comments/model";
import { hasPinParts } from "@cawco/core/comments/validate";
import { detach } from "@cawco/core/detach";
import { stillUnsent, type UnsentDraft } from "@cawco/core/unsent-words";
import { artifactWords } from "@cawco/core/words/artifacts";
import { commentWords } from "@cawco/core/words/comments";
import { notSent } from "@cawco/core/words/held-sends";
import { previewWords } from "@cawco/core/words/preview";
import { untrack } from "svelte";
import { z } from "zod";
import { ThreadEntrySchema } from "#lib/cawco/stored-shapes.js";
import { graceWhile } from "#lib/platform/grace-while.svelte.js";
import { readJson, unstore, writeJson } from "#lib/platform/storage.js";
import { holdArtifact, noteArtifact } from "../artifact-names.svelte";
import {
  type ArtifactDoc,
  type ArtifactView,
  type DocSync,
  joinArtifact,
  keepOpenWrites,
  LINK_DOWN_MS,
  type ListHold,
} from "./artifact-doc";
import type { PaneNotice } from "./pane-notice.svelte";
import type { PaneSubject } from "./pane-subject.svelte";
import { enterBeside } from "./pass";
import type { PreviewFrame } from "./preview-frame.svelte";
import type { PreviewReach } from "./preview-reach.svelte";
import { endUnsent, onUnsent, unsentOf } from "./unsent-words";

const refusedKey = (id: string) => `cawco-refused-replies:${id}`;
const sendRefusedKey = (id: string) => `cawco-refused-send:${id}`;
/** The person's comments the hub refused, whole. */
const refusedPinsKey = (id: string) => `cawco-refused-comments:${id}`;
/**
 * How long the page's link has to come back once the pane's own stands,
 * before the page is read as standing where the hub serves it no more, ms:
 * past y-websocket's longest wait between two tries (2.5 s) and an entry
 * made beside it. Our call.
 */
const GONE_AFTER_MS = 6000;
/** What closed the page's link, as the page said it (artifact.ts `closedBecause`). */
const lostWhy = (error: unknown): string =>
  typeof error === "string" ? error : previewWords.linkClosed;
export interface PaneDocDeps {
  /** The name a sheet's state is shown by, as the design graph's States menu says it (core `shownName`); null where the graph hasn't said that sheet. */
  readonly directionName: (key: string) => string | null;
  readonly instanceId: () => string;
  readonly paneNotice: PaneNotice;
  readonly paneSubject: PaneSubject;
  readonly previewFrame: PreviewFrame;
  readonly previewReach: PreviewReach;
  readonly stateName: (file: string, story: string) => string | null;
  readonly writeLooks: () => void;
}
export class PaneDoc {
  readonly #deps: PaneDocDeps;

  /*
   * The page keeps its own state (Projects spec §5.10): the overlay joins
   * the artifact's live document itself, on the path `cawco:hello` names.
   * The pane joins the same doc too (artifact-doc.ts): the pins' threads,
   * which the rail and the thread read and the person writes. The person's
   * comments, replies, resolves, ink and picks go to the session on their
   * Send (the hub's artifacts/service.ts `send`).
   */
  view = $state.raw<ArtifactView | null>(null);

  doc: ArtifactDoc | null = null;

  /**
   * The person's comments the hub refused, whole, each with its reason
   * (`notSent`), kept on the device: listed with the rest, never let go,
   * and written again by Try again (`retryPin`).
   */
  refusedPins = $state.raw<Pin[]>([]);

  /**
   * The person's writes on a pin the hub refused (artifact-doc.ts
   * `refusedBy`, core `lostWrites`), by pin: each reply as written, a
   * resolve or reopen, a delete, and the hub's reason. Kept on the device
   * apart from the doc, and said on the pin where it was made, not
   * sent, with the reason and Try again (`retryPin`), its replies in
   * their thread where they stood. A reload keeps them.
   */
  refusedReplies = $state.raw<RefusedReplies>({});

  /**
   * Send all the hub refused: the note it went with and the hub's reason,
   * said in the rail's note where it was pressed (CommentRail `sendRefused`),
   * the held comments still held and the note as written, ready to send
   * again. Kept on the device; a reload keeps it.
   */
  sendRefused = $state.raw<{ note: string; why: string } | null>(null);

  /** What a page's own storage kept unsent before the update core unsent-words.ts names, as this device holds it (unsent-words.ts). */
  #kept = $state.raw<UnsentDraft[]>([]);

  /** What of it the hub still lacks, once its doc is held: each the person's to send or delete, a comment of its own numbered after the rest. */
  readonly unsent = $derived.by((): ReadonlyMap<string, UnsentDraft> => {
    const { view } = this;
    if (!view || this.#kept.length === 0 || this.listHold !== "ready") {
      return new Map();
    }
    const pins = new Map(view.pins.map((pin) => [pin.id, pin]));
    let last = Math.max(0, ...view.pins.map((pin) => pin.number));
    return new Map(
      stillUnsent(this.#kept, pins, view.gone).map((draft) => {
        const on = pins.get(draft.pin.id);
        last += on ? 0 : 1;
        const pin = { ...draft.pin, number: on?.number ?? last };
        return [pin.id, { ...draft, pin }];
      })
    );
  });

  /** Those of {@link unsent} that are comments of their own, not replies in a thread the hub holds. */
  readonly unsentPins = $derived.by((): UnsentDraft[] => {
    const held = new Set(this.view?.pins.map((pin) => pin.id));
    return [...this.unsent.values()].filter(({ pin }) => !held.has(pin.id));
  });

  /**
   * The pins the page doesn't draw on their element, and why, as the page
   * read them in its own view (overlay pins.ts `cawco:pins-unplaced`): gone
   * from the page as it draws it, hidden there, or made in a view it draws
   * the page otherwise than. Each stands in the moved tray beside those the
   * doc holds moved ({@link pins}); none of it is written to the doc, whose
   * moved marks the one view the hub names writes.
   */
  pageUnplaced = $state.raw<Record<string, Unplaced & { at: string }>>({});

  readonly pins = $derived.by(() => {
    const all = [
      ...(this.view?.pins ?? []),
      ...this.unsentPins.map((draft) => draft.pin),
    ];
    const held = all.map((pin) => {
      const thread = withKeptReplies(
        withKeptReplies(pin.thread, this.refusedReplies[pin.id]?.entries ?? []),
        this.unsent.get(pin.id)?.pin.thread ?? []
      );
      // Not drawn on its element in the page's view: it stands with the moved, read here alone.
      const away = pin.movedAt ? undefined : this.pageUnplaced[pin.id];
      return thread === pin.thread && !away
        ? pin
        : { ...pin, thread, ...(away ? { movedAt: away.at } : {}) };
    });
    const known = new Set(held.map((pin) => pin.id));
    const more = this.refusedPins.filter((pin) => !known.has(pin.id));
    return more.length > 0
      ? [...held, ...more].sort((a, b) => a.number - b.number)
      : held;
  });

  /** Why the page doesn't draw pin `id` on its element in its own view ({@link pageUnplaced}); undefined where it does, or the doc holds it moved. */
  readonly awayOf = (id: string): Unplaced | undefined => {
    const away = this.view?.pins.some((pin) => pin.id === id && pin.movedAt)
      ? undefined
      : this.pageUnplaced[id];
    // A state named as the graph's States menu names it, and a direction as its switch does, which the page can't read.
    return away?.why === "story"
      ? {
          ...away,
          state:
            (away.direction && this.#deps.directionName(away.direction)) ||
            (this.#deps.stateName(away.file, away.story) ?? away.state),
        }
      : away;
  };

  /** Whether the pane holds the doc yet: until it does, no count or list reads as none. */
  docSync = $state<DocSync>({ state: "reading" });

  /** The first sync has outlasted `--duration-loop`: the list's skeleton stands in (The Real Wait Rule). */
  readonly readingLong = graceWhile(() => this.docSync.state === "reading");

  /** What the Comments list stands on: quiet inside the grace, then reading, the pins once held, or why they weren't. */
  readonly listHold = $derived.by<ListHold>(() => {
    switch (this.docSync.state) {
      case "synced":
      case "lost":
        return "ready";
      case "failed":
        return { failed: this.docSync.why };
      case "reading":
        break;
    }
    return this.readingLong.current ? "reading" : "quiet";
  });

  /** The page's doc's link to the hub, as the page says it (`cawco:sync`): what closed it, while it stands lost. */
  pageLost = $state<string | null>(null);

  readonly pageIsLost = $derived(this.pageLost !== null);

  /** The page's link was lost to silence (overlay artifact.ts `Link.silent`): its silence was the grace. */
  pageSilent = $state(false);

  /** The page's link has stood lost {@link LINK_DOWN_MS} from its first close, whatever each close said, or was lost to silence. */
  pageDown = $state(false);

  /**
   * The comments aren't reaching the agent: the page's link or the pane's
   * has stood lost {@link LINK_DOWN_MS} (the pane's own is graced in
   * artifact-doc.ts), or fell silent (core doc-link.ts `SILENT_MS`), so a
   * drop y-websocket reopens says nothing; what
   * closed it, word for word. The pane's own line over the page says the hub
   * can't be reached while it stands: what the person picks then is on the
   * page alone, and reaches the hub once it is back. What the person marks meanwhile is kept on
   * the device (artifact-doc.ts, overlay artifact.ts).
   */
  readonly linkDown = $derived(
    (this.pageDown ? this.pageLost : null) ??
      (this.docSync.state === "lost" ? this.docSync.why : null)
  );

  /** Try again on the comments' links: the pane's socket opened again now, and the page's through a new entry. */
  relink = () => {
    this.doc?.retry();
    this.enterAgain(true);
  };

  /**
   * The head's line under the name (the artifact panel's surface brief, Artifact panel): the ask the
   * session gave it, carried by the panel's frame, so it stands from the
   * first frame in every state from on its way to failed; once the person's
   * Send is in and the session has not changed the artifact or its ask since
   * (the doc's `sentAt` past its `revisedAt`), "Sent to" the session that
   * heard it, so nothing reads as asked of them. Answers the hub could get to no session
   * say so, with why, until a Send goes.
   */
  readonly headLine = $derived.by(() => {
    if (this.view?.notSent) {
      return notSent(this.view.notSent);
    }
    if (!(
      this.view?.sentAt &&
      (!this.view.revisedAt || this.view.sentAt > this.view.revisedAt)
    )) {
      return this.#deps.paneSubject.artifact?.ask ?? "";
    }
    const { sentTo } = this.view;
    return sentTo
      ? artifactWords.sentTo(this.#deps.paneSubject.nameOf(sentTo).mid)
      : commentWords.sent;
  });

  /**
   * The head's Comments count: the rail's Open tab, every pin not resolved,
   * a moved one too, as the hub counts them. Drawn only above 0 (The Earned
   * Count Rule), only while the rail is shut (its Open tab says it while it
   * stands), and 0 until the doc is held, so a count not read yet is never
   * drawn.
   */
  readonly openCount = $derived(
    this.docSync.state === "synced"
      ? this.pins.filter((pin) => !pin.resolvedAt).length
      : 0
  );

  /** The comments the person holds to send together (core `pinHeld`): Send all's count. */
  readonly heldCount = $derived(this.pins.filter(pinHeld).length);

  /** Send all: every held comment and reply let go in one write with the note; the hub's next delivery carries them (core `sendHeld`). */
  readonly sendHeldNow = (note: string): string | null => {
    if (!this.doc) {
      return previewWords.lostComments.sent;
    }
    const refused = this.doc.sendHeld(note);
    // Gone to the hub: a refusal of it comes back (`keepRefused`).
    if (refused === null && this.#deps.paneSubject.artifactId) {
      this.keepSendRefused(this.#deps.paneSubject.artifactId, null);
    }
    return refused;
  };

  /**
   * What Send sends (the artifact panel's surface brief, How comments reach the session): each pick
   * since the last Send. The person's comments go by themselves. Drawn only
   * above 0.
   */
  readonly unsentCount = $derived(
    this.view
      ? Object.values(this.view.choices).filter(
          (entry) => !this.view?.sentAt || entry.at > this.view.sentAt
        ).length
      : 0
  );

  /** The files' key the page said it is ready to be loaded again for (`cawco:files-moved`); null once it was, or for none. */
  #filesAsked = $state.raw<string | null>(null);

  /** The key the pane last loaded the page again for: once each. */
  #filesTaken: string | null = null;

  /**
   * A folder preview's page says its files moved to key `message.key`, no
   * pointer down on it. Its word only says when: the page is loaded again
   * once the hub's doc, on the pane's own link, holds that key, and only
   * where the hub named this load's address at another (`filesAt`).
   */
  heardFilesMoved(message: Record<string, unknown>) {
    this.#filesAsked = typeof message.key === "string" ? message.key : null;
  }

  constructor(deps: PaneDocDeps) {
    this.#deps = deps;
    $effect(() => {
      const key = this.#filesAsked;
      const { filesAt } = this.#deps.previewReach;
      if (
        key === null ||
        filesAt === null ||
        key !== this.view?.folderKey ||
        key === filesAt ||
        key === this.#filesTaken
      ) {
        return;
      }
      untrack(() => {
        this.#filesTaken = key;
        this.#filesAsked = null;
        this.#deps.previewFrame.loadAgain();
      });
    });
    $effect(() => {
      if (!this.pageIsLost) {
        this.pageDown = false;
        return;
      }
      if (this.pageSilent) {
        this.pageDown = true;
        return;
      }
      const said = setTimeout(() => {
        this.pageDown = true;
      }, LINK_DOWN_MS);
      return () => clearTimeout(said);
    });
    // The page's link stood down: its socket's own backoff goes on, carrying a
    // pass entered once in the spell, whatever ended the one it loaded with.
    $effect(() => {
      if (this.pageDown) {
        untrack(() => this.enterAgain(false));
      }
    });
    // The hub is back on the pane's link and the page's stays lost: its address is another's by now.
    $effect(() => {
      if (!(this.pageDown && this.docSync.state === "synced")) {
        return;
      }
      const gone = setTimeout(() => {
        this.leaveGone();
      }, GONE_AFTER_MS);
      return () => clearTimeout(gone);
    });
    $effect(() => {
      const id = this.#deps.paneSubject.artifactId;
      const session = this.#deps.instanceId();
      // A browser keeps nothing in a doc: no pins, no ink, no picks (§5.11, "Private").
      if (!id || this.#deps.paneSubject.isBrowser) {
        return;
      }
      this.docSync = { state: "reading" };
      this.pageLost = null;
      this.pageSilent = false;
      this.pageUnplaced = {};
      this.refusedPins = readJson(
        refusedPinsKey(id),
        z.array(z.unknown()),
        []
      ).filter(hasPinParts);
      this.refusedReplies = readJson(
        refusedKey(id),
        z.record(
          z.string(),
          z.object({
            entries: z.array(ThreadEntrySchema),
            why: z.string(),
            resolved: z.boolean().optional(),
            deleted: z.literal(true).optional(),
          })
        ),
        {}
      );
      this.sendRefused = readJson(
        sendRefusedKey(id),
        z.object({ note: z.string(), why: z.string() }).nullable(),
        null
      );
      // A chip naming this artifact, a pin or a card of it reads it live from here.
      const hold = holdArtifact(id);
      const joined = joinArtifact(
        session,
        id,
        (next) => {
          this.view = next;
          hold.show({ pins: next.pins, choices: next.choices });
        },
        (sync) => {
          this.docSync = sync;
        },
        // The hub didn't keep a write of the pane's: said where the page's own
        // refusals are, and the person's words in it kept aside in their thread.
        (why, lost) => {
          this.#deps.paneNotice.say({ message: why, again: null });
          this.keepRefused(id, why, lost);
        }
      );
      this.doc = joined;
      this.view = null;
      return () => {
        // A look waiting on its ping is written before its doc goes (the pane laid out again, closed, another artifact).
        this.#deps.writeLooks();
        joined.destroy();
        hold.release();
        this.doc = null;
      };
    });
    // What pages kept unsent before the update, read as the pane opens and as the move brings more.
    $effect(() => {
      const id = this.#deps.paneSubject.artifactId;
      this.#kept = [];
      if (!id || this.#deps.paneSubject.isBrowser) {
        return;
      }
      let live = true;
      const read = () => {
        unsentOf(id).then(
          (drafts) => {
            if (live) {
              this.#kept = drafts;
            }
          },
          (error: unknown) => console.warn("[unsent] not read:", error)
        );
      };
      read();
      const stop = onUnsent((changed) => {
        if (changed === id) {
          read();
        }
      });
      return () => {
        live = false;
        stop();
      };
    });
    // What the hub holds all of by now (sent meanwhile, or its comment deleted) is let go of.
    $effect(() => {
      if (this.docSync.state !== "synced" || !this.view) {
        return;
      }
      const ended = this.#kept
        .map(({ pin }) => pin.id)
        .filter((id) => !this.unsent.has(id));
      if (ended.length > 0) {
        untrack(() => this.endUnsent(ended));
      }
    });
    // Each drawn on the page at its place, once the page has said it is ready.
    $effect(() => {
      const drafts = this.unsentPins;
      if (this.#deps.previewFrame.connected) {
        untrack(() =>
          this.#deps.previewFrame.post({ type: "cawco:unsent-pins", drafts })
        );
      }
    });
    // What this pane holds names itself to the chips that name it: no chip asks the hub for it.
    $effect(() => {
      const shown = this.#deps.paneSubject.artifact;
      const session = this.#deps.instanceId();
      // One on its way is named by the hub's own answer, not by the press.
      if (shown && !this.#deps.paneSubject.opening) {
        // Untracked: the note reads what it writes, so two panes naming one
        // artifact for two sessions (a states file's drawings) re-ran each
        // other's effect without end.
        untrack(() =>
          noteArtifact(shown.id, {
            instanceId: session,
            kind: shown.kind,
            name: shown.name,
            title: shown.title,
          })
        );
      }
    });
  }

  /** `next` as the pane keeps it, on the device too. */
  keepReplies(id: string, next: RefusedReplies) {
    this.refusedReplies = next;
    if (Object.keys(next).length > 0) {
      writeJson(refusedKey(id), next);
    } else {
      unstore("local", refusedKey(id));
    }
  }

  /** `next` as the pane keeps it, on the device too. */
  keepSendRefused(id: string, next: { note: string; why: string } | null) {
    this.sendRefused = next;
    if (next) {
      writeJson(sendRefusedKey(id), next);
    } else {
      unstore("local", sendRefusedKey(id));
    }
  }

  /** `next` as the pane keeps it, on the device too. */
  keepPins(id: string, next: Pin[]) {
    this.refusedPins = next;
    if (next.length > 0) {
      writeJson(refusedPinsKey(id), next);
    } else {
      unstore("local", refusedPinsKey(id));
    }
  }

  /** The person's Send of what comment `id` holds unsent from before; why it wasn't, else null. */
  readonly sendUnsent = (id: string): string | null => {
    const draft = this.unsent.get(id);
    if (!draft) {
      return null;
    }
    // Only over a standing link: what the hub holds of it by now is what keeps it from going twice.
    if (!(this.doc && this.docSync.state === "synced")) {
      return commentWords.hubAway;
    }
    const sent = this.doc.sendDraft(draft);
    if (typeof sent === "string") {
      return sent;
    }
    // Words in a resolved thread reopen it, as a reply does.
    if (sent.resolvedAt) {
      this.doc.resolve(id, false);
    }
    this.#deps.previewFrame.post({ type: "cawco:commented", pin: sent });
    this.endUnsent([id]);
    return null;
  };

  /** What comments `ids` hold unsent from before let go: sent, or deleted. */
  endUnsent(ids: string[]) {
    const id = this.#deps.paneSubject.artifactId;
    this.#kept = this.#kept.filter(({ pin }) => !ids.includes(pin.id));
    if (id) {
      detach(endUnsent(id, ids), "endUnsent");
    }
  }

  /** Comment `pin`, which the hub refused, out of the device's keep (deleted, or written again); undefined when it is none of them. */
  letGoRefused(pin: string): Pin | undefined {
    const id = this.#deps.paneSubject.artifactId;
    const kept = this.refusedPins.find((one) => one.id === pin);
    if (id && kept) {
      this.keepPins(
        id,
        this.refusedPins.filter((one) => one !== kept)
      );
    }
    return kept;
  }

  /** Reply `entry` on pin `pin`, which the hub refused, out of the device's keep; whether it was one of them. */
  letGoRefusedReply(pin: string, entry: string): boolean {
    const id = this.#deps.paneSubject.artifactId;
    const { [pin]: kept, ...rest } = this.refusedReplies;
    const entries = kept?.entries.filter((one) => one.id !== entry) ?? [];
    if (!(id && kept) || entries.length === kept.entries.length) {
      return false;
    }
    const over =
      entries.length === 0 && kept.resolved === undefined && !kept.deleted;
    this.keepReplies(
      id,
      over ? rest : { ...rest, [pin]: { ...kept, entries } }
    );
    return true;
  }

  /** A refusal's writes the hub doesn't hold, each kept aside with its reason where it was made. */
  keepRefused(id: string, why: string, lost: RefusedWrites) {
    const next = keepAside(this.refusedReplies, lost, why);
    this.keepReplies(id, next);
    const at = new Date().toISOString();
    const pins = lost.pins.map((pin) => ({ ...pin, notSent: { at, why } }));
    if (pins.length > 0) {
      this.keepPins(id, [...this.refusedPins, ...pins]);
      for (const pin of pins) {
        this.#deps.previewFrame.post({
          type: "cawco:uncommented",
          pin: pin.id,
        });
      }
    }
    if (lost.sendHeld) {
      this.keepSendRefused(id, { note: lost.sendHeld.note, why });
    }
  }

  /**
   * The page's socket opened again through the entry a frame's load takes
   * (preview/pass.ts): the lock refuses a socket whose pass ended or was
   * replaced since the page loaded (hub preview.ts `atTheLock`, a 401 the
   * browser says only as code 1006), and only a new entry gives the browser
   * a pass its next open carries, with no reload. `said`: the person asked
   * (Try again), so an entry the hub won't give is the failure band.
   */
  async enterAgain(said: boolean) {
    const origin = this.#deps.previewReach.paneOrigin;
    if (!origin) {
      return;
    }
    const refused = await enterBeside(origin);
    if (refused && said) {
      this.#deps.paneNotice.say({
        message: previewWords.passRefused(refused),
        again: null,
      });
    }
    this.#deps.previewFrame.post({ type: "cawco:reconnect" });
  }

  /**
   * The page stands at an address the hub serves it no more at (its port
   * went to another while the tab slept, hub preview-ports.ts
   * `reclaimOne`), so its own link never comes back: what it shows that the
   * hub never had is kept first, over the pane's link (artifact-doc.ts
   * `keepOpenWrites`), and then the page is loaded where it is served now.
   * One whose writes weren't kept stays as it stands, the pane's own line
   * saying the hub can't be reached, until the pane's link next comes back.
   */
  leaveGone = async (): Promise<void> => {
    const id = this.#deps.paneSubject.artifactId;
    if (!id) {
      return;
    }
    try {
      await keepOpenWrites(this.#deps.instanceId(), id);
    } catch (error) {
      console.warn("[cawco] this page's writes weren't kept:", error);
      return;
    }
    if (this.pageDown && id === this.#deps.paneSubject.artifactId) {
      this.#deps.previewFrame.loadElsewhere();
    }
  };

  /** The pins the page said it doesn't draw, and why (`cawco:pins-unplaced`), every one each time: each keeps when it was first heard so. */
  heardUnplaced(message: Record<string, unknown>) {
    const at = new Date().toISOString();
    this.pageUnplaced = Object.fromEntries(
      Object.entries(unplacedOf(message.pins)).map(([id, one]) => [
        id,
        { ...one, at: this.pageUnplaced[id]?.at ?? at },
      ])
    );
  }

  /** The page's doc's link to the hub (overlay artifact.ts `Link`): a lost one is said once it has stood, or at once when lost to silence (`cawco:sync`). */
  heardSync(message: Record<string, unknown>) {
    this.pageLost = message.state === "lost" ? lostWhy(message.error) : null;
    this.pageSilent = message.state === "lost" && message.silent === true;
  }
}
