import {
  type ArtifactPlace,
  artifactStopHref,
} from "@cawco/core/artifact-needs";
import { readPins } from "@cawco/core/comments/model";
import { controllerOf } from "@cawco/core/controller";
import { getMeta } from "@cawco/core/doc-meta";
import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import { shortId } from "@cawco/core/short-id";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { reachWords } from "@cawco/core/words/reach";
import { ElysiaStatus, problem } from "elysia";
import type { ArtifactRow } from "../db/artifacts";
import type { ArtifactUnnamed } from "../decision-program";
import {
  byHandle,
  type Handled,
  handleId,
  isHandle,
  namesAny,
} from "../handles";
import { sessionLabel } from "../labels";
import { artifactReachable, thingKey, thingOf } from "../reach";
import { isSetupPage } from "../setup";
import type { ArtifactServiceDeps } from "./deps";

/** How a tool names an artifact: its id or handle, else its name. */
const ARTIFACT_KEYS: Handled<{
  id: string;
  kind: string;
  name: string;
}> = {
  id: (row) => row.id,
  names: (row) => [row.name],
  said: (row) => `${row.name} (${row.kind} ${shortId(row.id)})`,
};

/** The id of the one artifact among `rows` that `asked` names; thrown when it names none or several. */
const artifactByHandle = (
  asked: string,
  rows: readonly { id: string; kind: string; name: string }[]
): string => byHandle(asked, rows, ARTIFACT_KEYS, "artifact").id;

/**
 * The id of the one artifact among `rows` (read here) that `asked` names
 * ({@link artifactByHandle}); refused in its words when it names none or
 * several, or the read fails: a refusal of the call, never the hub's own
 * fault.
 */
export const artifactNamed = (
  asked: string,
  rows: () => readonly { id: string; kind: string; name: string }[]
): string | ArtifactUnnamed => {
  try {
    return artifactByHandle(asked, rows());
  } catch (error) {
    return problem(404, {
      code: "artifact-unnamed",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
};

/** A whole artifact id, which needs no resolving. */
const WHOLE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * The project whose page draws artifact `row`, or null: a project's setup
 * page (setup.ts `isSetupPage`) is never drawn in a session's panel, by any
 * show. While its project is not set up it is drawn as the board (decision
 * page `onboarding-first-minutes`, card `draft-where`), the one editor of
 * the draft; once it is, in the project's Decisions tab (core
 * `setupLanding`).
 */
export const boardOf = (row: ArtifactRow): string | null =>
  row.projectId !== null && isSetupPage(row) ? row.projectId : null;

export const named = (row: Pick<ArtifactRow, "kind" | "name">) =>
  `the ${row.kind} "${row.name}"`;

/** Why a session reads no artifact `id`: `row`, when there is one, is another's it does not see, and the call that asks for it; else there is none. */
const unseenWords = (row: ArtifactRow | undefined, id: string): string =>
  row
    ? reachWords.seeRefused(named(row), row.id)
    : artifactToolWords.noArtifact(id);

/** What createAccess reads of the artifact service: its deps, and the service's parts it calls, each read when called. */
export interface AccessContext {
  db: ArtifactServiceDeps["db"];
  deps: ArtifactServiceDeps;
  docs: ArtifactServiceDeps["docs"];
}

/** Who may do what to an artifact: a session's relationship to it (holder, maker, its line above or under, the project it leads, the one it left the artifact in) and each act's rule over those. */
export const createAccess = (ctx: AccessContext) => {
  const { db, deps, docs } = ctx;

  /** The session whose panel holds `row`; none for a project's page whose session is gone (schema.ts `artifacts.instanceId`). */
  const holder = (row: ArtifactRow): InstanceRow | undefined =>
    row.instanceId === null ? undefined : deps.instance(row.instanceId);
  /**
   * What a create of `kind` and `name` in `owner`'s panel lands on: in a
   * project, its page of that name whoever wrote it (a project's page is the
   * project's by its name, db/artifacts.ts `projectPage`); else the owner's
   * own of that kind and name.
   */
  const namedFor = (
    owner: InstanceRow,
    kind: ArtifactRow["kind"],
    name: string
  ): ArtifactRow | undefined =>
    (kind === "page" && owner.projectId
      ? db.projectPage(owner.projectId, name)
      : undefined) ?? db.byName(owner.id, kind, name);
  const sessionOf = (id: string) =>
    deps.instance(id) ??
    problem(404, {
      code: "artifact-session-unknown",
      detail: "Session not found.",
    });
  /**
   * How `instance` reaches `row` to see it (reach.ts `reaches`): its own
   * (it holds or made it), its line's, its project's as its lead, left to
   * its project, or granted; null when it does not.
   */
  const seenBy = (instance: InstanceRow, row: ArtifactRow) =>
    deps.reach.reaches(instance, artifactReachable(row), "see");
  /**
   * Whether `instance` writes `row` as one of its line: a session above or
   * under it holds or made it (reach.ts, way `line`), whether its maker is
   * at work or ended, and it is no one's own reading (`meta.reading`),
   * which stays its maker's alone. The owner's pick of 2026-11-22 (card
   * "Stop the duplicate stories?", "One per screen"): a design one tree
   * builds is one artifact, updated in place by whichever of its sessions
   * writes next, after one screen of the repository picker reached him as
   * `location-picker` and `location-picker-now` when a sibling's create of
   * the same name was refused while its maker was still at work. It holds
   * through the holder: a delegate's artifact lands in its parent's panel
   * (service.ts `ownerFor`), which is in every sibling's line, so siblings
   * still write that one row; what a sibling holds in its own panel is
   * its own (the owner on card passing-work#side, 2026-12-01).
   */
  const sharesWith = (instance: InstanceRow, row: ArtifactRow): boolean =>
    row.heldFor === null &&
    seenBy(instance, row) === "line" &&
    getMeta(docs.doc(row.id), "reading") !== true;
  /**
   * The other sessions of `instance`'s line that hold an artifact, in the
   * line's order, each with its row and its artifacts, newest first: one
   * read of the artifacts and one of their holders' rows, so a read costs
   * what the line holds, not its size. Walked
   * one session at a time, with a turn's input check on each, an
   * orchestrator's 1,347 delegates held the hub's thread for 2.6 s on every
   * artifact_list (2026-10-24, nightly 5540 rolled back for it).
   */
  const holdersInLine = (
    instance: InstanceRow
  ): { artifacts: ArtifactRow[]; row: InstanceRow }[] => {
    const others = [...deps.line(instance)].filter((id) => id !== instance.id);
    const held = Map.groupBy(db.ofInstances(others), (row) => row.instanceId);
    const rows = new Map(
      deps
        .instances([...held.keys()].filter((id): id is string => id !== null))
        .map((row) => [row.id, row])
    );
    return others.flatMap((id) => {
      const row = rows.get(id);
      const artifacts = held.get(id);
      return row && artifacts ? [{ row, artifacts }] : [];
    });
  };
  /** The artifacts of the other sessions of `instance`'s line in its project. */
  const ofLine = (
    instance: InstanceRow,
    holders = holdersInLine(instance)
  ): ArtifactRow[] =>
    holders.flatMap(({ row, artifacts }) =>
      row.projectId === instance.projectId ? artifacts : []
    );
  /**
   * The artifacts the session can name and read ({@link readable}), each
   * once, those it answers first: its own, its project's it answers, its
   * line's, its project's pages and those of the projects it
   * is the conversation of. What its project's cold writers left ({@link leftInProject})
   * and what it was granted ({@link beyond}) come after these, only for what
   * none of them names ({@link whole}, service.ts `pinOf`).
   */
  const nameable = (instance: InstanceRow): ArtifactRow[] => {
    const seen = new Map<string, ArtifactRow>();
    const holders = holdersInLine(instance);
    const pagesOf = (projectId: string) =>
      db.ofProject(projectId).filter((one) => one.kind === "page");
    for (const row of [
      ...answerable(instance, holders),
      ...ofLine(instance, holders),
      ...(instance.projectId ? pagesOf(instance.projectId) : []),
      ...deps.ledProjects(instance).flatMap(pagesOf),
    ]) {
      if (!seen.has(row.id)) {
        seen.set(row.id, row);
      }
    }
    return [...seen.values()];
  };
  /** The artifacts `instance` was granted to see (reach.ts `grantedTo`): each named by a grant, and those a granted session holds or made. */
  const grantedTo = (instance: InstanceRow): ArtifactRow[] =>
    deps.reach.grantedTo(instance).flatMap((key) => {
      const { id } = thingOf(key);
      switch (key) {
        case thingKey.artifact(id): {
          const row = db.get(id);
          return row ? [row] : [];
        }
        case thingKey.session(id):
          return [...db.ofInstance(id), ...db.ofMaker(id)];
        default:
          return [];
      }
    });
  /** What the session sees past what it can name first ({@link nameable}): what its project's cold writers left, and what it was granted; each once. */
  const beyond = (instance: InstanceRow): ArtifactRow[] => [
    ...new Map(
      [...leftInProject(instance), ...grantedTo(instance)].map((row) => [
        row.id,
        row,
      ])
    ).values(),
  ];
  /**
   * The artifact `asked` names for `instance`: a whole id, bare or in its
   * link, as given, else its handle or its name among the artifacts the
   * session can name ({@link nameable}), else, when it names none of those,
   * among the rest it sees ({@link beyond}, and any whose id the handle
   * begins that reach.ts lets it see), so a name of its own never turns
   * ambiguous by another's; refused when none or several are (handles.ts),
   * in words that list its own.
   */
  const whole = (instance: InstanceRow, asked: string) => {
    const id = handleId(asked);
    if (WHOLE_ID.test(id)) {
      return id;
    }
    const near = nameable(instance);
    return artifactNamed(asked, () => {
      if (namesAny(asked, near, ARTIFACT_KEYS)) {
        return near;
      }
      const far = [
        ...new Map(
          [
            ...beyond(instance),
            ...(isHandle(asked)
              ? db.named(id).filter((row) => sees(instance, row))
              : []),
          ].map((row) => [row.id, row])
        ).values(),
      ];
      return namesAny(asked, far, ARTIFACT_KEYS) ? far : near;
    });
  };
  /** The whole id of the artifact session `instanceId` names ({@link whole}). */
  const namedIn = (instanceId: string, asked: string) => {
    const session = sessionOf(instanceId);
    return session instanceof ElysiaStatus ? session : whole(session, asked);
  };
  /** The session's artifact `id`; refused when it is another session's or not there. */
  const own = (instance: InstanceRow, asked: string) => {
    const id = whole(instance, asked);
    if (id instanceof ElysiaStatus) {
      return id;
    }
    const row = db.get(id);
    // Another session holds one it sees: said as theirs, never as missing.
    const way =
      row?.instanceId &&
      row.instanceId !== instance.id &&
      seenBy(instance, row);
    if (row && way) {
      return problem(403, {
        code: "artifact-others",
        detail: artifactToolWords.othersArtifact(
          `${named(row)[0]?.toUpperCase()}${named(row).slice(1)}`,
          row.instanceId ? shortId(row.instanceId) : ""
        ),
      });
    }
    if (!row || row.instanceId !== instance.id) {
      return problem(404, {
        code: "artifact-unknown",
        detail: artifactToolWords.noArtifact(id),
      });
    }
    return row;
  };
  /**
   * Artifact `id` for the person's change from session `panelId`'s panel
   * (its thumbnail, a sheet's Save, Verify), with the session that holds
   * it, which the change is made as: one the panel holds ({@link viewed}),
   * refused as not there otherwise. The person acts there, as their Send does
   * (preview-routes.ts); a session's own tools keep to {@link own}, so no
   * agent changes another session's artifact.
   */
  const panelHeld = (panelId: string, id: string) => {
    const row = viewed(panelId, id);
    if (row instanceof ElysiaStatus) {
      return row;
    }
    const owner = holder(row);
    if (!owner) {
      return problem(404, {
        code: "artifact-unknown",
        detail: artifactToolWords.noArtifact(id),
      });
    }
    return { owner, row };
  };
  /** The sessions above `writer` (reach.ts `above`). */
  const above = (writer: InstanceRow): Set<string> => deps.reach.above(writer);
  /** Whether `row` is what its writers left in `instance`'s project (reach.ts `left`). */
  const leftFor = (
    instance: InstanceRow,
    row: ArtifactRow,
    find?: (id: string) => InstanceRow | undefined,
    judged?: Map<string, boolean>
  ): boolean => deps.reach.left(instance, artifactReachable(row), find, judged);
  /**
   * Every artifact of `instance`'s project its writers left there
   * ({@link leftFor}): one read of the project's artifacts and one of their
   * writers' rows, each writer judged once.
   */
  const leftInProject = (instance: InstanceRow): ArtifactRow[] => {
    if (!instance.projectId) {
      return [];
    }
    const rows = db
      .ofProject(instance.projectId)
      .filter(
        (row) => row.instanceId !== null && row.instanceId !== instance.id
      );
    const writers = new Map(
      deps
        .instances([
          ...new Set(
            rows.flatMap((row) => [
              ...(row.instanceId === null ? [] : [row.instanceId]),
              ...(row.madeBy ? [row.madeBy] : []),
            ])
          ),
        ])
        .map((writer) => [writer.id, writer])
    );
    const judged = new Map<string, boolean>();
    return rows.filter((row) =>
      leftFor(instance, row, (id) => writers.get(id), judged)
    );
  };
  /**
   * Artifact `asked` for a delete, named as every artifact tool names one
   * (its id, handle or name, {@link whole}): the session's own
   * ({@link own}), or another session's whose work item ended
   * ({@link ArtifactServiceDeps.itemEnded}) or whose asks are over for good
   * ({@link ArtifactServiceDeps.finished}: ended, its workspace archived or
   * moved on, its conversation gone, nothing to give it a turn again) when
   * this session is up the writer's delegation tree, at any depth, so
   * whoever is up the tree cleans up after a session that can no longer
   * act. Once its writers are cold or gone for good and no one up their
   * tree is warm ({@link leftFor}), any session of its project deletes it, after its pins are resolved: the
   * person's pins are answered before they go. Its content stays the
   * writer's while it is warm. Refused otherwise, naming who deletes it.
   */
  const deletable = (instance: InstanceRow, asked: string) => {
    const id = whole(instance, asked);
    if (id instanceof ElysiaStatus) {
      return id;
    }
    const row = db.get(id);
    const writer = row && row.heldFor === null ? holder(row) : undefined;
    if (!(row && writer) || writer.id === instance.id) {
      return own(instance, id);
    }
    const up = above(writer).has(instance.id);
    if (up && (deps.itemEnded(writer) || deps.finished(writer))) {
      return row;
    }
    const whose = `${named(row)[0]?.toUpperCase()}${named(row).slice(1)} is ${sessionLink(writer.id, sessionLabel(writer).name)}'s`;
    if (leftFor(instance, row)) {
      const open = [...readPins(docs.doc(row.id)).values()].filter(
        (pin) => !pin.resolvedAt
      ).length;
      if (open === 0) {
        return row;
      }
      return problem(409, {
        code: "artifact-pins-open",
        detail: artifactToolWords.pinsOpenFirst(whose, open),
      });
    }
    return up
      ? problem(403, {
          code: "artifact-maker-deletes",
          detail: artifactToolWords.makerDeletes(whose),
        })
      : problem(403, {
          code: "artifact-not-in-tree",
          detail: artifactToolWords.notInTree(whose),
        });
  };
  /**
   * Artifact `id` for a change: the session owns it or made it (a delegate
   * goes on updating and reading what it handed to its parent), another
   * session of its line holds it ({@link sharesWith}), or its
   * writers left it in the session's project ({@link leftFor}).
   */
  const revisable = (instance: InstanceRow, asked: string) => {
    const id = whole(instance, asked);
    if (id instanceof ElysiaStatus) {
      return id;
    }
    const row = db.get(id);
    if (row?.madeBy === instance.id) {
      return row;
    }
    if (row && (sharesWith(instance, row) || leftFor(instance, row))) {
      return row;
    }
    return own(instance, id);
  };
  /**
   * Artifact `id` for the session's own look that changes nothing (its
   * show): its own, one it made, or another session's it sees
   * ({@link sees}); refused as not there otherwise. Every change keeps to {@link own}.
   */
  const viewable = (instance: InstanceRow, asked: string) => {
    const id = whole(instance, asked);
    if (id instanceof ElysiaStatus) {
      return id;
    }
    const row = db.get(id);
    return row && sees(instance, row)
      ? row
      : problem(404, {
          code: "artifact-unknown",
          detail: unseenWords(row, id),
        });
  };
  /**
   * Artifact `id` for the person's show from session `instance`'s view:
   * any a session of the fleet holds, or one `instance` sees ({@link sees})
   * that none holds; refused as not there otherwise. Where it opens is
   * the show's ({@link Artifacts.show}).
   */
  const showable = (instance: InstanceRow, asked: string) => {
    const id = whole(instance, asked);
    if (id instanceof ElysiaStatus) {
      return id;
    }
    const row = db.get(id);
    return row && (row.instanceId !== null || sees(instance, row))
      ? row
      : problem(404, {
          code: "artifact-unknown",
          detail: artifactToolWords.noArtifact(asked),
        });
  };
  /**
   * Where the person's show of `row` (`found`, or the version it is held
   * for) from session `instance`'s view goes instead of that panel: the
   * panel of the session holding it, at `at` (core `artifactStopHref`),
   * when `instance`'s panel does not hold it ({@link inPanelOf}); null when
   * it opens here, or is a project's setup page, which lands where its show
   * says (service.ts `landingOf`).
   */
  const inItsSession = (
    instance: InstanceRow,
    found: ArtifactRow,
    row: ArtifactRow,
    at: ArtifactPlace
  ): { opened: false; why: string; href: string } | null =>
    row.instanceId === null || inPanelOf(instance, found) || boardOf(row)
      ? null
      : {
          opened: false,
          why: artifactToolWords.inItsSession(row.name),
          href: artifactStopHref(row.instanceId, row.id, at),
        };
  /**
   * Whether `instance` may show and read `row` without changing it: it
   * reaches it to see (reach.ts `reaches`). The one rule for a look
   * ({@link viewable}), and the heart of what a decision page's Canvas and
   * Preview pieces show ({@link embeds}).
   */
  const sees = (instance: InstanceRow, row: ArtifactRow): boolean =>
    seenBy(instance, row) !== null;
  /**
   * Whether session `instance`'s panel holds `row` for the person: one the
   * session sees ({@link sees}), or one a session under it holds, whatever
   * project that session works in. The one rule of what the person opens in
   * a session's panel (its show, its view's word, its doc, its Send), and so
   * of every artifact Library lists there (service.ts `filesOf`): what is
   * listed opens where it is listed. A delegate is not held to its parent's
   * project once either is placed in another, and an agent's reach stops at
   * that line (reach.ts); the person's own does not.
   */
  const inPanelOf = (instance: InstanceRow, row: ArtifactRow): boolean =>
    sees(instance, row) ||
    (row.instanceId !== null && deps.under(instance).has(row.instanceId));
  /** Whether the person's view of session `panelId`'s panel shows `row`: one that panel holds ({@link inPanelOf}), or a page of that session's own, which outlives a session the hub keeps no more. */
  const inView = (panelId: string, row: ArtifactRow): boolean => {
    if (row.instanceId === panelId) {
      return true;
    }
    const panel = deps.instance(panelId);
    return panel !== undefined && inPanelOf(panel, row);
  };
  /** Artifact `id` as the person's view of session `panelId`'s panel names it ({@link inView}), refused as not there otherwise. */
  const viewed = (panelId: string, id: string) => {
    const row = db.get(id);
    return row && inView(panelId, row)
      ? row
      : problem(404, {
          code: "artifact-unknown",
          detail: artifactToolWords.noArtifact(id),
        });
  };
  /**
   * Page `id` of the session's own project, whoever wrote it: a later
   * session there, or its Caw, reads its program and revises it (a link is
   * an `after` on the dependent decision, Projects spec §5.8). Undefined for
   * a page of no project, another project's, or a held next version.
   */
  const projectPage = (
    instance: InstanceRow,
    id: string
  ): ArtifactRow | undefined => {
    const row = db.get(id);
    return row?.kind === "page" &&
      row.heldFor === null &&
      row.projectId !== null &&
      row.projectId === instance.projectId
      ? row
      : undefined;
  };
  /**
   * Whether the session's read of `row` counts as its owner's: the owner's
   * own, and a conversation's of his project's pages, always have. Its maker's, and
   * another session's of the project, leave the owner's unread.
   */
  const readsForOwner = (instance: InstanceRow, row: ArtifactRow): boolean =>
    row.instanceId === instance.id ||
    (row.madeBy !== instance.id &&
      (answerable(instance).some((one) => one.id === row.id) ||
        ledPage(instance, row.id) !== undefined));
  /**
   * The artifacts whose pins a session answers: its own, and, for a
   * project's conversation (Caw), those of every session of its project,
   * whose ended writer's marks come to him, one the hub keeps no more
   * among them. No other session's.
   */
  const answerable = (
    instance: InstanceRow,
    holders = holdersInLine(instance)
  ): ArtifactRow[] => [
    ...db.ofInstance(instance.id),
    // Its delegates' that have ended: their marks come to it (server.ts
    // `deliverArtifactMarks`). Only a delegate holding an artifact is asked.
    ...holders.flatMap(({ row, artifacts }) =>
      controllerOf(row) === instance.id && deps.ended(row) ? artifacts : []
    ),
    ...deps
      .ledProjects(instance)
      .flatMap((projectId) =>
        db
          .ofProject(projectId)
          .filter(
            (row) =>
              row.instanceId !== instance.id &&
              (holder(row)?.projectId ?? projectId) === projectId
          )
      ),
  ];
  /** Page `id`, when it belongs to a project `instance` is the conversation of. */
  const ledPage = (
    instance: InstanceRow,
    id: string
  ): ArtifactRow | undefined => {
    const row = db.get(id);
    return row?.kind === "page" &&
      row.projectId &&
      deps.ledProjects(instance).includes(row.projectId)
      ? row
      : undefined;
  };
  /**
   * Artifact `id`, when the session answers its pins ({@link answerable}),
   * or when it is a page of a project the session is the conversation of or works in
   * ({@link projectPage}), whatever became of its writer, or when it sees
   * it ({@link sees}: its line's, its led project's, left to its
   * project, or granted); refused when none. A held next version is read by
   * whoever reads its artifact: the parent reviews what its maker changed.
   */
  const readable = (
    instance: InstanceRow,
    asked: string
  ): ArtifactRow | NotReadable => {
    const id = whole(instance, asked);
    if (id instanceof ElysiaStatus) {
      return id;
    }
    const next = db.get(id);
    if (next?.heldFor) {
      const held = readable(instance, next.heldFor);
      return held instanceof ElysiaStatus ? held : next;
    }
    const row =
      answerable(instance).find((one) => one.id === id) ??
      ledPage(instance, id) ??
      projectPage(instance, id) ??
      (next && sees(instance, next) ? next : undefined);
    return (
      row ??
      problem(404, {
        code: "artifact-unknown",
        detail: unseenWords(next, id),
      })
    );
  };
  /** Artifact `id` as the person reads it from session `instance`'s panel: one the session reads ({@link readable}), or one its panel holds ({@link inPanelOf}). */
  const panelRead = (instance: InstanceRow, id: string) => {
    const read = readable(instance, id);
    return read instanceof ElysiaStatus ? viewed(instance.id, id) : read;
  };
  /** Why {@link readable} reads no artifact: a name that names none, or an id it may not read. */
  type NotReadable =
    | Exclude<ReturnType<typeof whole>, string>
    | ReturnType<
        typeof problem<404, { code: "artifact-unknown"; detail: string }>
      >;
  /**
   * Whether the session is the one the artifact's marks go to
   * ({@link ArtifactServiceDeps.answersTo}, artifacts/taker.ts): its writer;
   * once the writer takes no input, a session the trigger router gave its
   * project's things to. What it reads of them counts as heard.
   */
  const takes = (instance: InstanceRow, row: ArtifactRow): boolean => {
    if (row.instanceId === instance.id) {
      return true;
    }
    const to = deps.answersTo(holder(row), row);
    if ("nobody" in to) {
      return false;
    }
    return "session" in to
      ? to.session.id === instance.id
      : deps.ledProjects(instance).includes(to.route.projectId);
  };
  /**
   * Whether a decision page held by `owner` may draw `row` in its Canvas
   * and Preview pieces: one the owner sees ({@link sees}: its own, one it
   * made, its line's) or a page of its project
   * ({@link projectPage}). Never another project's.
   */
  const embeds = (owner: InstanceRow, row: ArtifactRow): boolean =>
    sees(owner, row) || projectPage(owner, row.id) !== undefined;

  return {
    namedIn,
    above,
    beyond,
    deletable,
    embeds,
    holder,
    inItsSession,
    inPanelOf,
    inView,
    leftInProject,
    nameable,
    namedFor,
    ofLine,
    own,
    panelHeld,
    panelRead,
    projectPage,
    readable,
    readsForOwner,
    revisable,
    sees,
    sessionOf,
    sharesWith,
    showable,
    takes,
    viewable,
    viewed,
    whole,
  };
};
