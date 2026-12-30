import {
  type ChoiceEntry,
  choiceEntryProblem,
  isChoiceEntry,
  noteText,
  takenBack,
} from "@cawco/core/choices";
import {
  activityLines,
  activityOf,
  activityRoom,
  answerChanges,
  answeredLines,
  bindChanges,
  carryChanges,
  isObject,
  keptActivity,
  readPins,
  seenOf,
} from "@cawco/core/comments/model";
import { type DecisionCard, pickMade, pickOf } from "@cawco/core/decisions";
import {
  type ArtifactChanges,
  type ChangedItem,
  docMeta,
  getMeta,
  type MetaMap,
  type QuestionClose,
  setMeta,
} from "@cawco/core/doc-meta";
import type { InstanceRow } from "@cawco/core/protocol";
import { changeLink } from "@cawco/core/references";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { commentAbroad } from "@cawco/core/words-with-files";
import { pageHash } from "@cawco/preview/proxy";
import { ElysiaStatus, problem } from "elysia";
import { applyPatch } from "rfc6902";
import type { Doc } from "yjs";
import type { ArtifactRow } from "../../db/artifacts";
import {
  type BuiltProgram,
  keptImagePaths,
  readKept,
  type StatementChange,
} from "../../decision-program";
import type { PageBuilt } from "../../page-problems";

import { metaOf, stateOf } from "../doc-state";
import { stillThere } from "../facts";
import { testedKeys } from "../overwrite";
import {
  cardChanges,
  cssEscape,
  htmlChanges,
  pictureChanges,
} from "../page-changes";
import { folderAt } from "../place-reads";
import { CARD_KEY } from "../questions";
import type {
  ArtifactInput,
  ArtifactRead,
  DecisionAnswer,
  Making,
  PageBroken,
  PageChange,
  PageFrom,
  PageWas,
  Revised,
  WorkFolder,
} from "../shapes";
import type { KindContext } from "./context";
import type { createPreviewKind } from "./preview";

/** An entry with no pick, as an answer: a pick taken back, with no note, is cleared; a card that never held one is still open, its note there or emptied. */
const unpickedAnswer = <Said extends { note?: string }, Withdrawn>(
  { unpicked }: ChoiceEntry,
  said: Said,
  withdrawn: Withdrawn
) => {
  if (unpicked && !said.note) {
    return { answer: "cleared" as const, ...said };
  }
  const { note } = said;
  return {
    answer: "open" as const,
    ...(note ? { note } : {}),
    ...withdrawn,
  };
};

/** How the person answered one choice a page asks ({@link DecisionAnswer}), from its entry in the doc's state. */
const answerOf = (
  asked: { card?: DecisionCard; id: string },
  entry: ChoiceEntry | undefined,
  current: string | null,
  close: QuestionClose | undefined
): DecisionAnswer => {
  const { card, id } = asked;
  const withdrawn =
    close?.as === "withdrawn"
      ? { withdrawn: { at: close.at, why: close.why } }
      : {};
  const question = card ? { question: card.question } : {};
  if (!entry) {
    return { id, ...question, answer: "open", ...withdrawn };
  }
  // Its files go with the Send that carries it (notes-said.ts): here they are names.
  const note = noteText(entry.note && commentAbroad(entry.note));
  const said = {
    at: entry.at,
    ...(current && entry.pageHash !== current
      ? { earlierRevision: true as const }
      : {}),
    ...(note ? { note } : {}),
  };
  // Answered in his own words, with no pick.
  if (entry.ownWords && said.note) {
    return { id, ...question, answer: "words", ...said, note: said.note };
  }
  // Put down without a pick: a dismissal recorded before answers in his own words existed holds them as its note.
  if (entry.dismissed) {
    return { id, ...question, answer: "dismissed", ...said };
  }
  if (entry.options.length === 0) {
    return { id, ...question, ...unpickedAnswer(entry, said, withdrawn) };
  }
  // Picked by the one rule every count reads (core `pickMade`); else a pick on options a revision took out.
  if (!pickMade(card, entry)) {
    return {
      id,
      ...question,
      answer: "gone",
      options: entry.options,
      gone: card ? pickOf(card, entry).gone : [],
      ...said,
    };
  }
  return {
    id,
    ...question,
    answer: "picked",
    options: entry.options.map((option) => {
      const label = card?.options.find((one) => one.id === option)?.label;
      return label ? { id: option, label } : { id: option };
    }),
    ...said,
    ...(entry.settled ? { settled: entry.settled } : {}),
    ...(entry.from ? { from: entry.from } : {}),
  };
};

/** The page hash the newest entry was made on: a preview's, which the hub never built. */
export const newestHash = (state: Record<string, ChoiceEntry>): string | null =>
  Object.values(state).sort((a, b) => b.at.localeCompare(a.at))[0]?.pageHash ??
  null;

/**
 * The entries a patched `state` (`after`) makes of `before`: each changed key
 * whole, the fields the agent left out filled in (no note, no value, the
 * page it was made on), stamped `at`; refused whole at the first one out of
 * the bridge's bounds.
 */
const patchedEntries = (
  before: Record<string, ChoiceEntry>,
  after: Record<string, unknown>,
  hash: string,
  at: string
) => {
  const next: Record<string, ChoiceEntry> = {};
  for (const [key, value] of Object.entries(after)) {
    if (Bun.deepEquals(value, before[key])) {
      continue;
    }
    const given = isObject(value) ? value : {};
    const options = given.options ?? [];
    const entry = {
      options,
      note:
        typeof given.note === "string"
          ? noteText(given.note)
          : (given.note ?? null),
      value: given.value ?? null,
      pageHash: given.pageHash ?? before[key]?.pageHash ?? hash,
      at,
      ...(Array.isArray(options) ? takenBack(before[key], options) : {}),
    };
    if (!isChoiceEntry(key, entry)) {
      return problem(422, {
        code: "artifact-patch-entry-unfit",
        detail: `${choiceEntryProblem(key, entry)} Nothing was changed.`,
      });
    }
    next[key] = entry;
  }
  return next;
};

/** What PageKind reads of the artifact service ({@link KindContext}). */
export type PageKindContext = Pick<
  KindContext,
  | "answersHad"
  | "brokenBy"
  | "cardLinks"
  | "choicesAsked"
  | "db"
  | "deps"
  | "docs"
  | "holder"
  | "holdsChange"
  | "mediaBuilt"
  | "mediaHeld"
  | "namedFor"
  | "read"
  | "routedOn"
  | "stampMeta"
  | "store"
  | "whole"
> &
  Pick<ReturnType<typeof createPreviewKind>, "warmPreviews">;

/** A page: HTML a session writes, or a decision page built from its program, each revision written to its folder, what it changed marked for the person until he has looked, and the pictures its Images show kept by the machine they were read on. */
export const createPageKind = (ctx: PageKindContext) => {
  const {
    db,
    deps,
    docs,
    holder,
    holdsChange,
    namedFor,
    store,
    warmPreviews,
    whole,
  } = ctx;

  /**
   * A page's files in its folder: its HTML, and a decision page's program
   * and the files its Images show (an earlier revision's go first); an HTML
   * page keeps no program.
   */
  const writePage = (
    id: string,
    html: string,
    program?: BuiltProgram
  ): Promise<Map<string, string>> => {
    // The Canvases and Previews this revision drops stay the page's pictures (needs.ts).
    const page = db.get(id);
    const was = page ? store.program(id) : undefined;
    if (page && was !== undefined) {
      const kept = new Set(
        program ? readKept(program.program).artifacts.map((one) => one.id) : []
      );
      keptAsMedia(
        page,
        readKept(was)
          .artifacts.map((one) => one.id)
          .filter((one) => !kept.has(one))
      );
    }
    const placed = store.write(id, html, program);
    if (program && page) {
      warmPreviews(page, program.read);
    }
    return placed;
  };
  /**
   * Marks each of `ids`, an option's media on decision page `page` of its
   * own session, as that page's (doc meta `mediaOf`): the page went, or a
   * revision of it dropped them, and they ask nothing of their own still.
   */
  const keptAsMedia = (page: ArtifactRow, ids: readonly string[]): void => {
    for (const id of ids) {
      const media = db.get(id);
      if (
        media?.instanceId === page.instanceId &&
        !docMeta(docs.doc(id)).has("mediaOf")
      ) {
        docs.transact(id, "hub", (doc) => setMeta(doc, "mediaOf", page.id));
      }
    }
  };
  /**
   * What a page's revision changed (page-changes.ts): a decision page's
   * cards, else an HTML page's elements, told at the elements its pins
   * stand on where a change falls inside one.
   */
  const pageChanges = (
    id: string,
    was: PageWas,
    now: {
      html: string;
      /** Each file the revision wrote, by its address, with its SHA-256 (page-store.ts `write`). */
      placed: ReadonlyMap<string, string>;
      program?: BuiltProgram | undefined;
    }
  ): ChangedItem[] => {
    if (now.program && was.program !== undefined) {
      return [
        ...cardChanges(readKept(was.program).cards, now.program.read.cards),
        ...pictureChanges(was.files, now.placed),
      ];
    }
    const anchors = [...readPins(docs.doc(id)).values()].flatMap((pin) =>
      "selector" in pin.anchor && !pin.anchor.frames?.length
        ? [pin.anchor.selector]
        : []
    );
    return htmlChanges(was.html, now.html, anchors);
  };
  /**
   * The agent answered pin `pin` at `at`, after the latest update: that
   * update's changes are its answer (core `answerChanges`), marked so on the
   * set and in the pin's lines.
   */
  const answeredHere = (doc: Doc, pin: string, at: string) => {
    const meta = docMeta(doc);
    const changes = meta.get("changes");
    if (!changes) {
      return;
    }
    const { items, bound } = answerChanges(
      changes,
      readPins(doc).values(),
      pin
    );
    if (bound.length === 0) {
      return;
    }
    meta.set("changes", { ...changes, items });
    const activity = activityOf(doc);
    activity.set(
      pin,
      answeredLines(activity.get(pin) ?? [], bound, at, activityRoom(doc, pin))
    );
  };
  /**
   * What an agent's update changed (`items`, page-changes.ts), marked in the
   * doc's meta under `revision` (core `ArtifactChanges`) until the person
   * has looked: each tied to the comment it answers or stands under (core
   * `bindChanges`, a reply since the update before it being the answer),
   * and what the last set held that he hasn't looked at carried in (core
   * `carryChanges`), so the set is everything since he looked. Each pin's
   * thread gains a line per change made for it (the doc's `activity`, core
   * `activityLines`), kept after he has looked.
   */
  const markRevision = (
    row: ArtifactRow,
    items: ChangedItem[],
    revision: (meta: MetaMap) => number
  ): ChangedItem[] => {
    let bound: ChangedItem[] = [];
    docs.transact(row.id, "hub", (doc) => {
      const meta = docMeta(doc);
      const was = meta.get("changes");
      const seen = new Set(
        was ? (seenOf(doc).get(String(was.revision)) ?? []) : []
      );
      const at = new Date().toISOString();
      const since = was?.at ?? row.createdAt.toISOString();
      const next = revision(meta);
      const fresh = bindChanges(items, readPins(doc).values(), since, next);
      bound = fresh;
      const changes: ArtifactChanges = {
        revision: next,
        at,
        since,
        items: carryChanges(was?.items ?? [], seen, fresh),
      };
      meta.set("changes", changes);
      const activity = activityOf(doc);
      for (const [pin, lines] of activityLines(fresh, at)) {
        activity.set(
          pin,
          keptActivity(
            [...(activity.get(pin) ?? []), ...lines],
            activityRoom(doc, pin)
          )
        );
      }
    });
    return bound;
  };
  /**
   * What an update marked, each by its link (core `changeLink`): what the
   * agent names each to the person by, and what the turn's row draws as its
   * chips. It is labelled by its words, which its mark says the kind of; a
   * component by its name as well, its words alone being what it holds.
   */
  const markedLinks = (
    id: string,
    items: readonly ChangedItem[]
  ): { marked?: string[] } => {
    const links = items.flatMap(({ anchor, changed, element, label }) =>
      changed
        ? [
            changeLink(
              id,
              anchor,
              changed,
              changed.thing === "component" && element && element !== label
                ? `${element} “${label}”`
                : label
            ),
          ]
        : []
    );
    return links.length > 0 ? { marked: links } : {};
  };
  /** Page `row`'s revision changed `items`: marked under its revision ({@link markRevision}). */
  const markChanges = (row: ArtifactRow, items: ChangedItem[]): ChangedItem[] =>
    markRevision(row, items, () => row.revision);
  /** A decision page's program as the hub keeps it; undefined for an HTML page or any other artifact. */
  const programOf = (row: ArtifactRow): string | undefined =>
    row.kind === "page" ? store.program(row.id) : undefined;
  /** A page's hash: its program's for a decision page, else its HTML's; none for anything else. */
  const pageHashOf = (
    html: string | null,
    program: BuiltProgram | undefined
  ): string | null => {
    if (program) {
      return pageHash(program.program);
    }
    return html === null ? null : pageHash(html);
  };
  /**
   * Where a decision page's Image files stand, kept in its doc's meta for
   * its revisions: the work folder it was last published from (`work`:
   * none for one published inline or from the project's folder), its path,
   * its machine and the reach it was read with ({@link workOf} reads them
   * back); and the machine each absolute picture it shows was read on
   * (`read`), a path naming a file on that machine alone.
   */
  const keepPictureSources = (
    row: ArtifactRow,
    program: BuiltProgram,
    sources: {
      folder?: { work: WorkFolder | undefined };
      read: (file: string) => string | undefined;
    }
  ) => {
    const read: Record<string, string> = {};
    for (const name of keptImagePaths(program.program).keys()) {
      const machine = name.startsWith("/") ? sources.read(name) : undefined;
      if (machine) {
        read[name] = machine;
      }
    }
    docs.transact(row.id, "hub", (doc) => {
      const meta = docMeta(doc);
      meta.set("pictureMachines", read);
      const { folder } = sources;
      if (!folder) {
        return;
      }
      const { work } = folder;
      if (work === undefined) {
        meta.delete("programDir");
        meta.delete("programMachine");
        meta.delete("programReach");
        return;
      }
      meta.set("programDir", work.dir);
      meta.set("programMachine", work.machineId);
      if ("reach" in work.reader && work.reader.reach) {
        meta.set("programReach", work.reader.reach);
      } else {
        meta.delete("programReach");
      }
    });
  };
  /** A published decision page's picture sources ({@link keepPictureSources}): its work folder, and each absolute picture read on its maker's machine. */
  const keepPublishedSources = (
    row: ArtifactRow,
    program: BuiltProgram | undefined,
    work: WorkFolder | undefined,
    maker: InstanceRow
  ) => {
    if (program) {
      keepPictureSources(row, program, {
        folder: { work },
        read: () => maker.machineId,
      });
    }
  };
  /**
   * The work folder decision page `row` was last published from, as its
   * meta keeps it ({@link keepPictureSources}), for a revision by
   * `reviser`: read with the reach of the place it was named at, or, named
   * on a machine (or kept before reaches were), as the reviser reads it
   * there. None for a page published with no folder.
   */
  const workOf = (
    row: ArtifactRow,
    reviser: InstanceRow
  ): WorkFolder | undefined => {
    const meta = docMeta(docs.doc(row.id));
    const dir = meta.get("programDir");
    const machineId = meta.get("programMachine");
    const reach = meta.get("programReach");
    if (typeof dir !== "string" || typeof machineId !== "string") {
      return;
    }
    return {
      dir,
      machineId,
      reader: Array.isArray(reach)
        ? { machineId, reach }
        : { instance: reviser, machineId },
    };
  };
  /**
   * The machine a revision of decision page `row` by session `reviser`
   * reads an absolute Image `file` on: the one a picture the page shows
   * was read on; for a name new to the page, the reviser's, which wrote
   * it. None for a picture the page shows with no machine kept (a page
   * published before machines were): the page keeps it. A relative name
   * is read in its work folder ({@link workOf}).
   */
  const revisionReadsOn = (
    row: ArtifactRow,
    reviser: InstanceRow,
    shown: ReadonlyMap<string, string>
  ): ((file: string) => string | undefined) => {
    const read = docMeta(docs.doc(row.id)).get("pictureMachines") ?? {};
    return (file) => {
      if (Object.hasOwn(read, file)) {
        return read[file];
      }
      return shown.has(file) ? undefined : reviser.machineId;
    };
  };
  /**
   * A page's next revision, for new HTML. A view joined to it morphs to the
   * new HTML in place, so the person has that revision on screen without a
   * new show.
   */
  const nextRevision = (row: ArtifactRow) => ({
    revision: row.revision + 1,
    updatedAt: new Date(),
    ...(docs.viewers(row.id) > 0 ? { openedRevision: row.revision + 1 } : {}),
  });
  /** A read's `decisions`: each choice the page asks, answered or not, on every read (one `since` a seq too); nothing for a page that asks none. */
  const decisionsOf = (
    row: ArtifactRow,
    state: Record<string, ChoiceEntry>,
    current: string | null
  ): Pick<ArtifactRead, "decisions"> => {
    const asked = ctx.choicesAsked(row);
    return asked.length > 0
      ? {
          decisions: asked.map((one) =>
            answerOf(
              one,
              state[one.id],
              current,
              getMeta(docs.doc(row.id), "questionsClosed")?.[
                `${CARD_KEY}${one.id}`
              ]
            )
          ),
        }
      : {};
  };
  /**
   * Work folder `dir` at the place `at` names for `instance` (its own when
   * absent), which it reaches to see: read as that place's own sessions
   * read it (place-reads.ts `folderAt`), as every tool that reads files
   * reads them.
   */
  const workAt = async (
    instance: InstanceRow,
    at: string | undefined,
    dir: string
  ) => {
    const place = deps.places.reachedPlace(instance, at, "see");
    if (place instanceof ElysiaStatus) {
      return place;
    }
    const folder = await folderAt(deps, instance, place, dir);
    if (folder instanceof ElysiaStatus) {
      return folder;
    }
    const work: WorkFolder = folder;
    return work;
  };
  /** Why a create's sources can't make a page, in words: more than one, none outside a project, or `at` with no `dir`; undefined when they can. */
  const pageSourcesUnfit = (
    instance: InstanceRow,
    input: Pick<ArtifactInput, "at" | "html" | "dir" | "program">
  ) => {
    const given = [input.program, input.html, input.dir].filter(
      (one) => one !== undefined
    ).length;
    if (given > 1) {
      return problem(400, {
        code: "artifact-page-sources",
        detail: "A page takes one of program, html or dir.",
      });
    }
    if (given === 0 && !instance.projectId) {
      return problem(400, {
        code: "artifact-page-source-none",
        detail:
          "A page takes program (a decision page, decision-page skill), html, or dir with your work folder.",
      });
    }
    if (input.at !== undefined && input.dir === undefined) {
      return problem(400, {
        code: "artifact-page-at-alone",
        detail: artifactToolWords.pageAtAlone,
      });
    }
  };
  /** What a create's page is built from, and the work folder it names ({@link workAt}); refused in words. */
  const pageFrom = async (
    instance: InstanceRow,
    input: Pick<ArtifactInput, "at" | "html" | "dir" | "program">
  ) => {
    let from: PageFrom = { folder: true };
    if (input.program !== undefined) {
      from = { program: input.program };
    } else if (input.html !== undefined) {
      from = { html: input.html };
    } else if (input.dir !== undefined) {
      const work = await workAt(instance, input.at, input.dir);
      if (work instanceof ElysiaStatus) {
        return work;
      }
      const named: { from: PageFrom; work: WorkFolder | undefined } = {
        from: { work },
        work,
      };
      return named;
    }
    const given: { from: PageFrom; work: WorkFolder | undefined } = {
      from,
      work: undefined,
    };
    return given;
  };
  /**
   * A page built from what a create names: its HTML, and a decision page's
   * program, the artifacts its media show checked against `owner`'s panel;
   * with the work folder it was read from, when it names one.
   */
  const pageBuilt = async (
    instance: InstanceRow,
    input: Pick<ArtifactInput, "at" | "name" | "html" | "dir" | "program">,
    owner: InstanceRow,
    keep: boolean
  ) => {
    const unfit = pageSourcesUnfit(instance, input);
    if (unfit) {
      return unfit;
    }
    const source = await pageFrom(instance, input);
    if (source instanceof ElysiaStatus) {
      return source;
    }
    const page = await built(instance, input.name, source.from, owner, keep);
    return page instanceof ElysiaStatus ? page : { ...page, work: source.work };
  };
  /** Refuses new HTML for what takes none: an artifact that is no page, or a decision page written as a program. */
  const takesHtml = (row: ArtifactRow) => {
    if (row.kind !== "page") {
      return problem(409, {
        code: "artifact-html-not-page",
        detail: `${row.name} is a ${row.kind}: only a page takes new HTML.`,
      });
    }
    if (programOf(row) !== undefined) {
      return problem(409, {
        code: "artifact-html-program",
        detail: `${row.name} is a decision page written as a program: revise it with statements.`,
      });
    }
  };
  /**
   * A create's page built, and what its program leaves broken on the picks
   * of the page it replaces and on the project's links between pages. A re-create held
   * for the parent is kept in its project's folder when they open it.
   */
  const createdPage = async (
    { maker, owner }: Making,
    input: ArtifactInput
  ) => {
    const was = namedFor(owner, "page", input.name);
    // Another session's page of the project's is the owner's once made again (placed).
    const page = await pageBuilt(
      maker,
      input,
      owner,
      !(was && holdsChange(maker, { ...was, instanceId: owner.id }))
    );
    if (page instanceof ElysiaStatus) {
      return page;
    }
    const broken = page.program
      ? await ctx.brokenBy(
          { id: was?.id, name: input.name, projectId: owner.projectId ?? null },
          page.program.read.cards
        )
      : undefined;
    if (broken instanceof ElysiaStatus) {
      return broken;
    }
    const made: {
      broken: PageBroken | undefined;
      html: string;
      program?: BuiltProgram;
      work: WorkFolder | undefined;
    } = { ...page, broken };
    return made;
  };
  /**
   * `deps.page`'s build, or its refusal: a program's, an artifact its media
   * show that `owner`'s panel may not draw (service `mediaHeld`), or a
   * design among them with no build to draw it from, waited on here
   * (service `mediaBuilt`), so no page is ever written with a hole where a
   * design stands. Then kept in the project's folder, unless it is a held
   * next version's (`keep` false), which ../versions.ts `promote` keeps
   * there.
   */
  const built = async (
    instance: InstanceRow,
    name: string,
    from: PageFrom,
    owner: InstanceRow,
    keep: boolean
  ): Promise<PageBuilt> => {
    const page = await deps.page(instance, name, from, (asked) =>
      whole(instance, asked)
    );
    if (page instanceof ElysiaStatus) {
      return page;
    }
    const unshown =
      page.program &&
      (ctx.mediaHeld(owner, page.program) ??
        (await ctx.mediaBuilt(page.program.read)));
    if (unshown) {
      return unshown;
    }
    const refused = keep
      ? await deps.keepPage(instance, name, {
          html: page.html,
          ...(page.program ? { program: page.program.program } : {}),
        })
      : undefined;
    return refused ?? page;
  };
  /**
   * Page or preview `row` as `artifact_read` reads it: the person's picks,
   * notes and Sends on the version they have before them, the server and
   * stage its newest version's, `now` (../versions.ts `newestVersion`), `held` naming
   * that one when its panel hasn't opened it.
   */
  const pageNow = (
    row: ArtifactRow,
    now: ArtifactRow,
    since: number | undefined,
    ownersRead: boolean
  ): ArtifactRead => {
    const theirs = ctx.read(row, since, ownersRead);
    if (now === row) {
      return theirs;
    }
    const { stage: _stage, workspace: _workspace, ...done } = theirs;
    const { stage, workspace } = ctx.read(now, undefined, false);
    return {
      ...done,
      ...(stage === undefined ? {} : { stage }),
      ...(workspace === undefined ? {} : { workspace }),
      held: now.id,
    };
  };
  /** New HTML `given` for page `row` ({@link pageChanged}): built, written, what it changed marked; its read after, as `ownersRead` says. */
  const htmlChanged = async (
    instance: InstanceRow,
    row: ArtifactRow,
    given: string,
    ownersRead: boolean
  ) => {
    const untaken = takesHtml(row);
    if (untaken) {
      return untaken;
    }
    const page = await built(
      instance,
      row.name,
      { html: given },
      holder(row) ?? instance,
      row.heldFor === null
    );
    if (page instanceof ElysiaStatus) {
      return page;
    }
    const { html } = page;
    const moved = stillThere(db.update(row.id, nextRevision(row)), row.id);
    const was = await store.revision(moved.id);
    const placed = await writePage(moved.id, html);
    // Every page open on it hears the new revision in the doc and morphs
    // in place (the overlay); nothing reloads.
    ctx.stampMeta(moved, pageHash(html));
    const fresh = markChanges(
      moved,
      was ? pageChanges(moved.id, was, { html, placed }) : []
    );
    const read: ArtifactRead = {
      ...ctx.read(moved, undefined, ownersRead),
      ...markedLinks(moved.heldFor ?? moved.id, fresh),
    };
    return read;
  };
  /**
   * New HTML for page `row` (its revision moves and every open view morphs
   * to it, its state kept), or a JSON Patch (RFC 6902) over its `state`
   * applied as one transaction; its read after, as `ownersRead` says.
   */
  const pageChanged = async (
    instance: InstanceRow,
    row: ArtifactRow,
    change: Exclude<PageChange, { statements: string }>,
    ownersRead: boolean
  ) => {
    if ("html" in change) {
      return await htmlChanged(instance, row, change.html, ownersRead);
    }
    // A decision page's state is its cards' picks and the person's dials:
    // no key of it is an agent's to write, so a patch never lands there,
    // whatever it names. A key it wrote beside the cards would become a
    // pick the moment a revision named a card by it.
    if (programOf(row) !== undefined) {
      return problem(409, {
        code: "artifact-patch-cards",
        detail: artifactToolWords.patchDecisionPage(row.name),
      });
    }
    const doc = docs.doc(row.id);
    const before = stateOf(doc);
    const after: Record<string, unknown> = structuredClone(before);
    const errors = applyPatch(after, change.patch);
    const failed = errors.findIndex((error) => error !== null);
    if (failed !== -1) {
      return problem(422, {
        code: "artifact-patch-failed",
        detail: `Operation ${failed} of the patch failed: ${errors[failed]?.message ?? "it does not apply"}. Nothing was changed.`,
      });
    }
    const replaced = ctx.answersHad(instance, row, {
      before,
      after,
      tested: testedKeys(change.patch, before),
    });
    if (replaced) {
      return replaced;
    }
    const next = patchedEntries(
      before,
      after,
      metaOf(doc).pageHash ?? newestHash(before) ?? "0".repeat(64),
      new Date().toISOString()
    );
    if (next instanceof ElysiaStatus) {
      return next;
    }
    const gone = Object.keys(before).filter((key) => !(key in after));
    docs.transact(row.id, "agent", (live) => {
      const state = live.getMap("state");
      for (const [key, entry] of Object.entries(next)) {
        state.set(key, entry);
      }
      for (const key of gone) {
        state.delete(key);
      }
    });
    return ctx.read(stillThere(db.get(row.id), row.id), undefined, ownersRead);
  };
  /** Decision page `row`'s program `existing` revised as `merged`, built on the folder and machines its pictures were read from, its media checked against its holder's panel ({@link built}). */
  const revisionBuilt = async (
    instance: InstanceRow,
    row: ArtifactRow,
    existing: string,
    merged: string
  ) => {
    const shown = store.shownPictures(row.id, existing);
    const readOn = revisionReadsOn(row, instance, shown);
    const page = await built(
      instance,
      row.name,
      {
        program: merged,
        work: workOf(row, instance),
        shown,
        readOn,
      },
      holder(row) ?? instance,
      row.heldFor === null
    );
    if (page instanceof ElysiaStatus) {
      return page;
    }
    const { program } = page;
    if (!program) {
      return problem(400, {
        code: "artifact-program-unbuilt",
        detail: "A program is required.",
      });
    }
    return { html: page.html, program, readOn };
  };
  /** Decision page `row`'s program `existing` revised as `merged`, built, checked and written; what changed. */
  const programRevised = async (
    instance: InstanceRow,
    row: ArtifactRow,
    existing: string,
    merged: { change: StatementChange; merged: string }
  ) => {
    // Said before anything is written: the merged program's cards against the person's picks and the project's pages.
    const broken = await ctx.brokenBy(row, readKept(merged.merged).cards);
    if (broken instanceof ElysiaStatus) {
      return broken;
    }
    const page = await revisionBuilt(instance, row, existing, merged.merged);
    if (page instanceof ElysiaStatus) {
      return page;
    }
    const { program, readOn } = page;
    const kept = readKept(existing).cards;
    const before = new Set(kept.map((card) => card.id));
    const after = program.read.cards.map((card) => card.id);
    const moved = stillThere(db.update(row.id, nextRevision(row)), row.id);
    const was = await store.revision(moved.id);
    const placed = await writePage(moved.id, page.html, program);
    keepPictureSources(moved, program, { read: readOn });
    const hash = pageHash(program.program);
    ctx.stampMeta(moved, hash);
    const changes = [
      ...cardChanges(kept, program.read.cards),
      ...pictureChanges(was?.files ?? new Map(), placed),
    ];
    const fresh = markChanges(moved, changes);
    const touched = new Set(
      changes.filter((item) => item.kind === "card").map((item) => item.anchor)
    );
    const routes = await ctx.routedOn(
      instance,
      moved.heldFor ?? moved.id,
      program.read.cards.filter((card) =>
        touched.has(`#decision-${cssEscape(card.id)}`)
      ),
      program.read.cards
    );
    if (routes instanceof ElysiaStatus) {
      return routes;
    }
    const revised: Revised = {
      ...(Object.keys(routes).length > 0 ? { routes } : {}),
      id: moved.id,
      revision: moved.revision,
      pageHash: hash,
      statements: merged.change,
      decisions: after,
      // The cards it put in or rewrote, each by its link: what the agent names them by.
      cards: ctx.cardLinks(
        moved.heldFor ?? moved.id,
        program.read.cards.filter((card) =>
          touched.has(`#decision-${cssEscape(card.id)}`)
        )
      ),
      moved: {
        added: after.filter((card) => !before.has(card)),
        removed: [...before].filter((card) => !after.includes(card)),
      },
      ...markedLinks(moved.heldFor ?? moved.id, fresh),
      ...(program.dropped.length > 0 ? { dropped: program.dropped } : {}),
      ...(broken ? { broken } : {}),
    };
    return revised;
  };

  return {
    answeredHere,
    createdPage,
    decisionsOf,
    keepPublishedSources,
    keptAsMedia,
    markChanges,
    markRevision,
    markedLinks,
    pageChanged,
    pageChanges,
    pageHashOf,
    pageNow,
    programOf,
    programRevised,
    writePage,
  };
};
