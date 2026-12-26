import {
  entryLines,
  pinDelivery,
  pinStandsOn,
  withoutHeld,
} from "@cawco/core/comments/deliver";
import {
  heldNoteOf,
  type Pin,
  pinReady,
  pinUnsent,
  readPin,
  readPins,
  stampHeard,
  type ThreadEntry,
  unheardEntries,
  writeDelivery,
} from "@cawco/core/comments/model";
import { docMeta, getMeta, type HeldNote, setMeta } from "@cawco/core/doc-meta";
import type { SendTaken } from "@cawco/core/held-sends";
import {
  artifactCommentsNotice,
  artifactSavesNotice,
} from "@cawco/core/injected";
import type { InkGroup } from "@cawco/core/ink";
import { pinName } from "@cawco/core/pin-name";
import type { InstanceRow } from "@cawco/core/protocol";
import { pinLink } from "@cawco/core/references";
import {
  type CanvasDirection,
  type StageError,
  stageErrorReason,
} from "@cawco/core/stage";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import {
  askedAgainLine,
  elsewhereSection,
  notedFilesLine,
  notedLine,
} from "@cawco/core/words/comment-lines";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Effect } from "effect";
import { problem } from "elysia";
import type { Doc } from "yjs";
import { CarriedFiles } from "../carried-files";
import type { ArtifactRow } from "../db/artifacts";
import type { SentMessageRow } from "../db/sends";
import type { HubTimer } from "../lifetime";
import type { ArtifactQuestion, ArtifactServiceDeps } from "./deps";
import { directionsOf } from "./facts";
import { heldPictures } from "./held-pictures";
import type { createPageStore } from "./page-store";
import { servedOf, sheetOf } from "./served";
import type { MarksDelivery, MarksOutcome } from "./shapes";
import {
  heardFromBuild,
  heardWith,
  type OwedError,
  storyErrorsOwed,
} from "./story-errors";
import { warned } from "./warned";

/**
 * Pin `pin`'s link on artifact `artifact`, labelled by what it stands on
 * (core pin-name.ts): what the agent names it by to the person, drawn as
 * the pin's chip (core references.ts).
 */
export const linkOfPin = (artifact: string, pin: Pin): string =>
  pinLink(artifact, pin.number, pinName(pin));

/** A section's problem as a delivery has heard it: the same one again is not news. */
const errorKey = (error: OwedError): string =>
  error.previewed ??
  `${error.kind}:${error.file}:${error.line}:${error.column}:${error.message}`;

/** Of the problems `heard` of a design, those its stage still stands on (`staged`): what is left of them once a new build of it is drawn. */
export const heardStanding = (
  heard: readonly string[],
  staged: readonly StageError[]
): string[] => {
  const standing = new Set(staged.map(errorKey));
  return heard.filter((key) => standing.has(key));
};

/** Each problem's heading in a delivery, by its kind, before its place. */
const ERROR_HEADING: Record<NonNullable<StageError["kind"]>, string> = {
  missing: "States file missing:",
  compile: "Compile error at",
  page: "Didn't load at",
};

/** One section's problem in a delivery: what and where, the stage's or Vite's words, and its code frame. */
const errorSection = (error: OwedError): string => {
  const at = `${error.file}${error.line ? `:${error.line}` : ""}${error.column ? `:${error.column}` : ""}`;
  return [
    `## ${error.previewed ? "Threw as drawn, in" : ERROR_HEADING[error.kind ?? "compile"]} ${at}`,
    `- ${stageErrorReason(error.message)}`,
    ...(error.frame ? ["```", error.frame, "```"] : []),
  ].join("\n");
};

/** A sentence's closing full stop, for one folded into another. */
const FINAL_STOP = /\.$/u;

/**
 * How long a sheet's saves and compile errors stay quiet before they go to
 * the session: since the last one. A burst of saves is a few seconds
 * apart, so 10 s of nothing reads as the burst done without leaving the
 * session waiting long for it. Our call.
 */
const MARKS_QUIET_MS = 10_000;

/**
 * How long the person's comments, replies, resolves and ink stay quiet
 * before they go to the session, since their last one: the owner's pick,
 * "Go by themselves" (2026-10-23), a few seconds after they're written. Past
 * the page's own pause before it posts their pictures (preview overlay/
 * page.ts `PICTURES_AFTER_MS`, 1.5 s), so the delivery carries them. 3 s,
 * our call.
 */
const COMMENTS_QUIET_MS = 3000;

/**
 * The longest a burst waits from its first mark: someone pinning steadily
 * for a minute is not held back past it. Our call.
 */
const MARKS_LONGEST_MS = 60_000;

/**
 * Whether what the person wrote on `pin` that its session hasn't heard asks
 * for work: any words of his, but a reply to an agent's question there,
 * which answers it (service.ts `pinThreadsMoved`). His resolve alone asks
 * for none.
 */
const asksWork = (pin: Pin): boolean => {
  const [first] = unheardEntries(pin);
  if (!first) {
    return false;
  }
  const at = pin.thread.findIndex((entry) => entry.id === first.id);
  return pin.thread[at - 1]?.ask === undefined;
};

/** The person's marks as the journal names them: each pin by number and id. */
const marksNamed = (pins: Pin[]): string =>
  pins.length > 0
    ? `${pins.length === 1 ? "pin" : "pins"} ${pins.map((pin) => `${pin.number} (${pin.id})`).join(", ")}`
    : "no marks";

/** Artifact `row` as the journal names it: its id, kind and name. */
export const labelOf = (
  row: Pick<ArtifactRow, "id" | "kind" | "name">
): string => `${row.id} (${row.kind} "${row.name}")`;

/** One delivery of artifact `row`'s marks in the journal: what it carried, for which session, and whether someone took it. */
const sayDelivery = (
  row: ArtifactRow,
  went: {
    errors: number;
    outcome: MarksOutcome;
    pins: Pin[];
    retry: boolean;
    saves: number;
  }
) => {
  const carried = [
    marksNamed(went.pins),
    ...(went.errors > 0 ? [`${went.errors} compile error(s)`] : []),
    ...(went.saves > 0 ? [`${went.saves} save(s)`] : []),
  ].join(", ");
  if (went.outcome.ok) {
    console.log(
      artifactToolWords.marksDelivered(
        labelOf(row),
        carried,
        row.instanceId,
        went.retry
      )
    );
  } else {
    console.warn(
      artifactToolWords.marksOwed(
        `${labelOf(row)} (${carried}, for ${row.instanceId ? `session ${row.instanceId}` : "no session"})`,
        went.outcome.reason
      )
    );
  }
};

/** What createMarks reads of the artifact service: its deps, and the service's parts it calls, each read when called. */
export interface MarksContext {
  addressOf: (id: string, doc: Doc) => string;
  db: ArtifactServiceDeps["db"];
  deps: ArtifactServiceDeps;
  docs: ArtifactServiceDeps["docs"];
  holder: (row: ArtifactRow) => InstanceRow | undefined;
  notSent: (id: string, owed: Pin[], why: string) => void;
  /** The questions to the person that comments on `pins` of `row` are work on. */
  questionsUnder: (
    row: ArtifactRow,
    pins: readonly Pin[]
  ) => ArtifactQuestion[];
  sendAnswered: (id: string) => Promise<void>;
  store: ReturnType<typeof createPageStore>;
  /** What came of a delivery that went, as each comment it carried is stamped. */
  takenBy: (outcome: Exclude<MarksOutcome, { ok: false }>) => SendTaken;
}

/** The person's marks (pins, replies, resolves, ink) and a sheet's saves and errors, delivered to the session that holds the artifact once quiet, asked again when an update moved what they stand on, and retried. */
export const createMarks = (ctx: MarksContext) => {
  const { db, deps, docs, holder, store } = ctx;

  /**
   * A delivered page's latest picture of the person's ink (the crop of the
   * last comment on ink that went) becomes a page's or preview's picture, as a
   * canvas keeps its own; `artifact_promote` writes it.
   */
  const keepInkPicture = (row: ArtifactRow, png: string | null) => {
    if (!png || row.kind === "canvas") {
      return;
    }
    store.keepPicture(row.id, Buffer.from(png, "base64"));
  };
  /*
   * The person's marks (pins, replies, resolves, and the ink a comment
   * stands on) go to the session by themselves: each change of theirs pushes the artifact's delivery back to
   * {@link COMMENTS_QUIET_MS} from now ({@link personMarked}), and one
   * delivery carries everything the session hasn't heard as one message. A
   * sheet's saves and compile errors go on the same delivery, pushed back
   * to {@link MARKS_QUIET_MS}. Neither waits past {@link MARKS_LONGEST_MS}
   * from the burst's first. The page posts its pictures of the marks it
   * just made beside the doc (page-posts.ts `artifactPictures`); they wait for the
   * delivery on disk, beside the artifact's own files ({@link held}), so a
   * hub restart between the marking and the delivery keeps them.
   */
  const bursts = new Map<string, { first: number; timer: HubTimer }>();
  const held = heldPictures(deps.root);
  const delivering = new Set<string>();
  /** The artifacts whose last delivery of the person's marks no one took: tried again as their session next runs (artifacts/service.ts `statusMoved`). */
  const untakenMarks = new Set<string>();
  const marked = (id: string, quiet = MARKS_QUIET_MS) => {
    const now = Date.now();
    const burst = bursts.get(id);
    deps.lifetime.cancel(burst?.timer);
    const first = burst?.first ?? now;
    const wait = Math.max(0, Math.min(quiet, first + MARKS_LONGEST_MS - now));
    bursts.set(id, {
      first,
      timer: deps.lifetime.after("artifact marks burst", wait, () => {
        bursts.delete(id);
        // One delivery at a time: what is still owed when it ends goes next.
        if (delivering.has(id)) {
          marked(id, quiet);
          return;
        }
        delivering.add(id);
        deps.lifetime.fork(
          "artifact marks delivered",
          warned(
            () => deliverMarks(id),
            `[artifacts] ${id}: the person's marks and the sheet's saves and errors were not delivered`
          ).pipe(
            Effect.andThen(
              warned(
                () => ctx.sendAnswered(id),
                `[artifacts] ${id}: the person's answers did not go by themselves`
              )
            ),
            Effect.ensuring(Effect.sync(() => delivering.delete(id)))
          )
        );
      }),
    });
  };
  /**
   * The person's own change to artifact `id`'s doc (a comment, a reply, a
   * resolve): what of it the session hasn't heard goes once their
   * changes have stood quiet {@link COMMENTS_QUIET_MS} ({@link marked}).
   */
  const personMarked = (id: string) => marked(id, COMMENTS_QUIET_MS);
  /**
   * What of the person's marks on an artifact's doc the session has not
   * heard: each pin ready to go (core `pinReady`, which holds back an apps'
   * tap pin until its words are written; until tsk-59), by number, what the
   * person holds left out (core `withoutHeld`); with every stroke group,
   * moved ones too, by id, for the ink a pin stands on. Ink goes only with
   * its comment: a group no pin stands on is never owed (the owner's pick,
   * 2026-11-11: "Only when you comment on it").
   */
  const marksOwed = (doc: Doc) => {
    const pins = [...readPins(doc).values()];
    return {
      pins,
      owed: pins
        .map(withoutHeld)
        .filter((pin) => pinUnsent(pin) && pinReady(pin))
        .sort((a, b) => a.number - b.number),
      groups: {
        ...Object.fromEntries(doc.getMap<InkGroup>("moved").entries()),
        ...Object.fromEntries(doc.getMap<InkGroup>("ink").entries()),
      },
    };
  };
  /**
   * What a delivery carried, stamped heard once someone took it: each pin as
   * it stands now, its entries that went stamped when unchanged and `heard`
   * what went (core `pinHeard`), so what the person wrote while it was on
   * its way stays owed; the stroke group each pin stands on, when it still
   * stands as it went; and the address they were made at. `taken`: by which
   * session, or held on their project for one (core held-sends.ts).
   */
  const stampDelivered = (
    id: string,
    sent: Pin[],
    strokes: InkGroup[],
    url: string,
    taken: SendTaken
  ) => {
    const at = new Date().toISOString();
    const went = new Map(strokes.map((group) => [group.id, group]));
    docs.transact(id, "hub", (live) => {
      for (const pin of sent) {
        const now = readPin(live, pin.id);
        if (now) {
          stampHeard(live, now, pin, at, taken);
        }
      }
      const ink = live.getMap<InkGroup>("ink");
      for (const group of [...ink.values()]) {
        const was = went.get(group.id);
        const unchanged = !!was && Bun.deepEquals(was.strokes, group.strokes);
        if (unchanged && !group.sentAt) {
          ink.set(group.id, { ...group, sentAt: at });
        }
      }
      setMeta(live, "sentUrl", url);
    });
  };
  /**
   * The person's Ask again on comments `again` of artifact `row`: an update
   * changed what each stands on and the agent never answered it there
   * (core `ChangedItem.answered`). Each goes to the session again, whole:
   * what it stands on, every word of the person's in its thread with what
   * each carries, and what changed under it, before and after, with its link to answer by. Refused
   * while a delivery is on its way, when none of them stands, or when no one
   * takes it.
   */
  const askAgain = async (row: ArtifactRow, again: ReadonlySet<string>) => {
    const instance = holder(row);
    const doc = docs.doc(row.id);
    const pins = [...readPins(doc).values()].filter((pin) => again.has(pin.id));
    if (pins.length === 0) {
      return problem(404, {
        code: "artifact-ask-again-gone",
        detail: artifactToolWords.askAgainGone,
      });
    }
    if (delivering.has(row.id)) {
      return problem(409, {
        code: "artifact-comments-on-their-way",
        detail:
          "Its comments are on their way to the session already, so this didn't go.",
      });
    }
    const changes = getMeta(doc, "changes");
    const url = ctx.addressOf(row.id, doc);
    const said = pins.map((pin) => ({
      pin,
      entries: pin.thread.filter(
        (entry) => entry.by === "person" && !entry.held
      ),
    }));
    const files = new CarriedFiles();
    carryAttachments(
      files,
      said,
      (pin) => held.picture(row.id, pin.id) ?? undefined
    );
    const sections = said.map(({ entries, pin }) =>
      [
        ...pinStandsOn(pin, url, directionsOf(row)),
        ...entryLines(entries, files.rides),
        ...(changes?.items ?? [])
          .filter((item) => item.pin === pin.id && !item.answered)
          .map((item) => askedAgainLine(item)),
        `- Pin: ${pin.id}`,
        `- Link: ${linkOfPin(row.id, pin)}`,
        artifactToolWords.askedAgain,
      ].join("\n")
    );
    delivering.add(row.id);
    try {
      const outcome = await deps.deliverMarks(instance, row, {
        text: artifactCommentsNotice(row, sections),
        images: files.images,
        attachments: files.attachments,
        by: "person",
      });
      sayDelivery(row, {
        pins,
        errors: 0,
        saves: 0,
        retry: true,
        outcome,
      });
      if (!outcome.ok) {
        return problem(503, {
          code: "artifact-comment-undelivered",
          detail: `The session didn't get the comment: ${outcome.reason.replace(FINAL_STOP, "")}. Ask again.`,
        });
      }
      if ("by" in outcome) {
        deps.changing.commented(
          row.id,
          outcome.by,
          ctx.questionsUnder(row, pins),
          Date.now()
        );
      }
      // The same words again, to whoever heard them this time.
      const at = new Date().toISOString();
      const taken = ctx.takenBy(outcome);
      docs.transact(row.id, "hub", (live) => {
        for (const { id } of pins) {
          const now = readPin(live, id);
          if (now) {
            writeDelivery(live, id, {
              heard: now.heard,
              notSent: now.notSent,
              sentAt: now.sentAt,
              ...("held" in taken ? { waitedAt: at } : { sentTo: taken.to }),
            });
          }
        }
      });
    } finally {
      delivering.delete(row.id);
    }
  };
  /**
   * A comment's Try again: comments `only` of artifact `row`, which a
   * delivery no one took left owed, go to the session now. Refused while a
   * delivery is on its way, when none of them is owed, or when no one takes
   * them (each pin says why again).
   */
  const retry = async (row: ArtifactRow, only: ReadonlySet<string>) => {
    if (!marksOwed(docs.doc(row.id)).owed.some((pin) => only.has(pin.id))) {
      return problem(409, {
        code: "artifact-comment-heard",
        detail:
          "Nothing new to send on this comment: the session has heard all of it.",
      });
    }
    if (delivering.has(row.id)) {
      return problem(409, {
        code: "artifact-comments-on-their-way",
        detail:
          "Its comments are on their way to the session already, so this didn't go.",
      });
    }
    delivering.add(row.id);
    try {
      const outcome = await deliverMarks(row.id, only);
      if (outcome !== "nothing" && !outcome.ok) {
        return problem(503, {
          code: "artifact-comment-undelivered",
          detail: `The session didn't get the comment: ${outcome.reason.replace(FINAL_STOP, "")}. It's kept; Try again.`,
        });
      }
    } finally {
      delivering.delete(row.id);
    }
  };
  /**
   * What went is let go of the held pictures, and what is gone from the doc;
   * a pin not sent yet keeps its own for its Send.
   */
  const letGoPictures = (id: string, went: string[], standing: Set<string>) => {
    const gone = new Set(went);
    for (const mark of held.marks(id)) {
      if (gone.has(mark) || !standing.has(mark)) {
        held.letGo(id, mark);
      }
    }
    // Nothing held now: its address goes with them, the last delivery's standing in.
    if (held.marks(id).length === 0) {
      held.drop(id);
    }
  };
  /**
   * How one delivery carries what the person's `entries` of each pin attach
   * (attachments design §5): each picture as an image block after its pin's
   * crop, in the order attached. A picture's number is its place in the message.
   */
  const carryAttachments = (
    files: CarriedFiles,
    said: { entries: ThreadEntry[]; pin: Pin }[],
    crop: (of: Pin) => string | undefined
  ): void => {
    for (const { entries, pin } of said) {
      const picture = crop(pin);
      if (picture) {
        files.picture(picture);
      }
      for (const entry of entries) {
        files.add(entry.attachments);
      }
    }
  };
  /** The person's note with the comments they held, as its delivery's own section: its words, and what it carries. */
  const noteSection = (
    { attachments, text }: HeldNote,
    files: CarriedFiles
  ): string[] => [
    files.said(text.trim() ? notedLine(text) : notedFilesLine, attachments),
  ];
  /** Each owed pin's section of artifact `artifact`, its link with it, what it carries named as the delivery carries it. */
  const pinSections = (
    artifact: string,
    owed: Pin[],
    groups: Record<string, InkGroup>,
    url: string,
    files: CarriedFiles,
    directions?: readonly CanvasDirection[],
    elsewhere = false
  ) =>
    owed.map((pin) =>
      pinDelivery(pin, {
        url,
        elsewhere,
        ...(directions ? { directions } : {}),
        link: linkOfPin(artifact, pin),
        carried: files.rides,
        ...(pin.ink && groups[pin.ink] ? { ink: groups[pin.ink].page } : {}),
      })
    );
  /**
   * The workspace or session's folder `row` is drawn from, when it is not
   * `holder`'s own (places.ts `sessionPlace`): a view the holder made of
   * its delegate's work, whose marks it routes there in one call
   * ({@link elsewhereSection}). None for a design folder, which is the
   * hub's own, or a row drawn from no tree.
   */
  const placeElsewhere = (
    row: ArtifactRow,
    heldBy: InstanceRow
  ): string | undefined => {
    const tree = sheetOf(row)?.workspace ?? servedOf(row)?.workspace;
    return tree &&
      workspaceIdKindOf(tree) !== "design" &&
      tree !== deps.places.sessionPlace(heldBy).id
      ? tree
      : undefined;
  };
  /**
   * Whose word a delivery to `heldBy` is: the person's while it carries any
   * of their acts (`acts`: their pins and saves owed), with where the sheet
   * stands when that is not `heldBy`'s own place ({@link placeElsewhere});
   * else the stage's, its compile errors alone, which its own notice says.
   */
  const whoseWord = (
    row: ArtifactRow,
    heldBy: InstanceRow | undefined,
    acts: number
  ): { by: MarksDelivery["by"]; elsewhere: string | undefined } =>
    acts > 0
      ? {
          by: "person",
          elsewhere: heldBy && placeElsewhere(row, heldBy),
        }
      : { by: "stage", elsewhere: undefined };
  /** The person's note of `at` went with their comments: the next delivery carries none. */
  const noteHeard = (
    id: string,
    at: NonNullable<ReturnType<typeof heldNoteOf>>["at"]
  ) =>
    docs.transact(id, "hub", (live) => {
      const meta = docMeta(live);
      if (meta.get("heldNote")?.at === at) {
        meta.delete("heldNote");
      }
    });
  /**
   * The questions `owed` is work on, which leave the person's list as
   * `heldBy` hears it (changing.ts): what the delivery says of them, and
   * their leaving once it was heard.
   */
  const questionsWorked = (
    row: ArtifactRow,
    heldBy: InstanceRow | undefined,
    owed: Pin[]
  ): {
    lines: string[];
    heard: (outcome: MarksOutcome, at: number) => void;
  } => {
    const work = owed.filter(asksWork);
    if (!heldBy || work.length === 0) {
      return { heard: () => undefined, lines: [] };
    }
    const own = ctx.questionsUnder(row, work);
    const told = deps.changing.told(row.id, heldBy.id, own);
    return {
      heard: (outcome, at) => {
        if ("by" in outcome) {
          deps.changing.commented(row.id, outcome.by, own, at);
        }
      },
      lines: told ? [told] : [],
    };
  };
  /**
   * Delivers what artifact `id` owes its session as one message: every pin
   * the session hasn't heard ({@link marksOwed}), with the ink it stands
   * on, each pin as its section or its one resolve line with what it carries,
   * the page's pictures of them; a sheet's saves and errors with them. With
   * `only` (a comment's Try again), those comments alone. Once someone took
   * it, what went is stamped heard ({@link stampDelivered}); when no one
   * did, it stays owed, each pin of it says why ({@link notSent}), and the
   * outcome says why (the writer's transcript keeps it as not sent:
   * artifact-events.ts `deliverArtifactMarks`). Nothing owed, nothing goes
   * (`nothing`).
   */
  const deliverMarks = async (
    id: string,
    only?: ReadonlySet<string>
  ): Promise<MarksOutcome | "nothing"> => {
    const row = db.get(id);
    if (!row) {
      held.drop(id);
      return "nothing";
    }
    const instance = holder(row);
    const doc = docs.doc(id);
    const all = marksOwed(doc);
    const { pins, groups } = all;
    // A comment's Try again carries that comment alone.
    const owed = all.owed.filter((pin) => !only || only.has(pin.id));
    const errors = errorsOwed(row, doc);
    const saves = savesOwed(row, doc);
    if (owed.length + errors.length + saves.length === 0) {
      return "nothing";
    }
    const url = ctx.addressOf(id, doc);
    // The person's note with what they held goes with the first delivery that carries any of it, ahead of them.
    const note = only || owed.length === 0 ? undefined : heldNoteOf(doc);
    const files = new CarriedFiles();
    const noted = note ? noteSection(note, files) : [];
    carryAttachments(
      files,
      owed.map((pin) => ({ pin, entries: unheardEntries(pin) })),
      (pin) => held.picture(id, pin.id) ?? undefined
    );
    const { by, elsewhere } = whoseWord(
      row,
      instance,
      owed.length + saves.length
    );
    const worked = questionsWorked(row, instance, owed);
    const marks = [
      ...(elsewhere ? [elsewhereSection(elsewhere, row.id)] : []),
      ...noted,
      ...pinSections(
        row.id,
        owed,
        groups,
        url,
        files,
        directionsOf(row),
        elsewhere !== undefined
      ),
      ...worked.lines,
    ];
    // A sheet's saves and compile errors go on the person's marks' own
    // channel; its errors alone are the stage's, to the sheet's maker.
    const outcome = await deps.deliverMarks(instance, row, {
      ...worded(row, by, { marks, errors, saves }),
      images: files.images,
      attachments: files.attachments,
    });
    sayDelivery(row, {
      pins: owed,
      errors: errors.length,
      saves: saves.length,
      retry: !!only,
      outcome,
    });
    if (!outcome.ok) {
      if (owed.length > 0) {
        untakenMarks.add(id);
      }
      errorsRefused(id, errors, outcome);
      ctx.notSent(id, owed, outcome.reason);
      return outcome;
    }
    untakenMarks.delete(id);
    if (note) {
      noteHeard(id, note.at);
    }
    const inked = owed.flatMap((pin) =>
      pin.ink && groups[pin.ink] ? [{ pin, group: groups[pin.ink] }] : []
    );
    const heardAt = Date.now();
    stampDelivered(
      id,
      owed,
      inked.map(({ group }) => group),
      url,
      ctx.takenBy(outcome)
    );
    worked.heard(outcome, heardAt);
    errorsHeard(id, errors, outcome);
    savesHeard(id, saves);
    keepInkPicture(
      row,
      inked
        .map(({ pin }) => held.picture(id, pin.id))
        .findLast((png) => png !== null) ?? null
    );
    letGoPictures(
      id,
      owed.map((pin) => pin.id),
      new Set(pins.map((pin) => pin.id))
    );
    return outcome;
  };
  /** The build's failure its session has yet to hear: a design's that waits on its first (unbuilt.ts), where no call of its heard it, or one's whose last build stands. */
  const unbuiltOwed = (row: ArtifactRow, doc: Doc): OwedError[] => {
    const unbuilt = getMeta(doc, "unbuilt");
    const unbuildable = getMeta(doc, "unbuildable");
    let message: string | undefined;
    if (unbuilt) {
      message =
        unbuilt.why === undefined || unbuilt.heard
          ? undefined
          : artifactToolWords.unbuiltTold(unbuilt.why);
    } else if (unbuildable !== undefined) {
      message = artifactToolWords.unbuildableTold(unbuildable);
    }
    const file = sheetOf(row)?.files[0] ?? "";
    return message === undefined
      ? []
      : [
          {
            column: null,
            file,
            frame: null,
            kind: "page",
            line: null,
            message,
            sheets: [file],
          },
        ];
  };
  /** The sheet's errors the session has not heard: its stage's, its build's ({@link unbuiltOwed}), and those its stories threw where a Preview shows them (story-errors.ts). */
  const errorsOwed = (row: ArtifactRow, doc: Doc): OwedError[] => {
    if (row.kind !== "component") {
      return [];
    }
    const meta = docMeta(doc);
    const stage = meta.get("stage");
    const already = new Set(meta.get("errorsHeard") ?? []);
    const staged = stage?.errors ?? [];
    return [
      ...[...staged, ...unbuiltOwed(row, doc)].filter(
        (error) =>
          !(already.has(errorKey(error)) || heardFromBuild(error, already))
      ),
      ...storyErrorsOwed(row.id, meta.get("faults"), staged, already),
    ];
  };
  /** A delivery carried these errors: the session has them, unread while their message is ({@link errorsSendMoved}). Held on the project, no session has them, and they stay owed. */
  const errorsHeard = (
    id: string,
    errors: OwedError[],
    outcome: Extract<MarksOutcome, { ok: true }>
  ) => {
    const { send } = outcome;
    if (errors.length === 0 || !("by" in outcome || send)) {
      return;
    }
    docs.transact(id, "hub", (live) => {
      const meta = docMeta(live);
      const already = meta.get("errorsHeard") ?? [];
      const keys = errors.map(errorKey);
      meta.set("errorsHeard", heardWith(already, keys));
      meta.delete("errorsUntaken");
      if (send) {
        meta.set("errorsUnread", {
          ...meta.get("errorsUnread"),
          [send.uuid]: {
            keys,
            ...(send.mode === "note" ? { waits: true } : {}),
          },
        });
      }
    });
  };
  /**
   * The message `send` that carried errors of artifact `id` moved: read, its
   * session knows of them; sent again as another, that one carries them;
   * never to be read, they are owed again, and the page they stand on says
   * why.
   */
  const errorsSendMoved = (
    id: string,
    { reason, replacedBy, state, uuid }: SentMessageRow
  ) => {
    if (
      state === "pending" ||
      !db.get(id) ||
      !getMeta(docs.doc(id), "errorsUnread")?.[uuid]
    ) {
      return;
    }
    docs.transact(id, "hub", (live) => {
      const meta = docMeta(live);
      const { [uuid]: moved, ...unread } = meta.get("errorsUnread") ?? {};
      if (!moved) {
        return;
      }
      if (state === "replaced" && replacedBy) {
        unread[replacedBy] = moved;
      } else if (state !== "read") {
        const heard = meta.get("errorsHeard") ?? [];
        meta.set(
          "errorsHeard",
          heard.filter((key) => !moved.keys.includes(key))
        );
        if (reason) {
          meta.set("errorsUntaken", { why: reason });
        }
      }
      if (Object.keys(unread).length > 0) {
        meta.set("errorsUnread", unread);
      } else {
        meta.delete("errorsUnread");
      }
    });
  };
  /** No session took a delivery that carried these errors: they stay owed, and the page they stand on says so. */
  const errorsRefused = (
    id: string,
    errors: OwedError[],
    { ended, reason: why }: Extract<MarksOutcome, { ok: false }>
  ) => {
    if (errors.length > 0) {
      docs.transact(id, "hub", (live) => {
        docMeta(live).set("errorsUntaken", {
          why,
          ...(ended ? { ended } : {}),
        });
      });
    }
  };
  /** What the person saved from a sheet's inspector, or kept with Tune on a sheet's stage or a served preview, that the session has not heard: one section each. */
  const savesOwed = (row: ArtifactRow, doc: Doc): string[] =>
    row.kind === "component" || row.kind === "preview"
      ? (getMeta(doc, "saves") ?? [])
      : [];
  /** A delivery carried these saves: the session has heard them. */
  const savesHeard = (id: string, saves: string[]) => {
    if (saves.length === 0) {
      return;
    }
    docs.transact(id, "hub", (live) => {
      const meta = docMeta(live);
      const now = meta.get("saves") ?? [];
      const left = now.filter((one) => !saves.includes(one));
      if (left.length > 0) {
        meta.set("saves", left);
      } else {
        meta.delete("saves");
      }
    });
  };
  /**
   * A delivery's words by whose they are ({@link whoseWord}): the person's
   * acts as their notice ({@link marksText}), or the stage's errors alone,
   * a section each, whose notice its session's own (artifact-events.ts
   * `stageErrors`).
   */
  const worded = (
    row: ArtifactRow,
    by: MarksDelivery["by"],
    said: { errors: OwedError[]; marks: string[]; saves: string[] }
  ):
    | { by: "person"; text: string }
    | { by: "stage"; errors: string[]; previewed: boolean } =>
    by === "person"
      ? { by, text: marksText(row, said.marks, said.errors, said.saves) }
      : {
          by,
          errors: said.errors.map(errorSection),
          previewed: said.errors.every((error) => error.previewed),
        };
  /**
   * A delivery of the person's acts in words: their marks under the
   * comments notice, a sheet's saves and compile errors with them; with no
   * mark, the saves under their own notice, errors with them.
   */
  const marksText = (
    row: ArtifactRow,
    marks: string[],
    errors: OwedError[],
    saves: string[]
  ): string =>
    marks.length > 0
      ? artifactCommentsNotice(row, [
          ...marks,
          ...saves,
          ...errors.map(errorSection),
        ])
      : artifactSavesNotice(row, [...saves, ...errors.map(errorSection)]);

  return {
    askAgain,
    bursts,
    delivering,
    errorsOwed,
    errorsSendMoved,
    held,
    marked,
    personMarked,
    retry,
    untakenMarks,
  };
};
