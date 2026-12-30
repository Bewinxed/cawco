import { posix } from "node:path";
import type { BrowserKey } from "@cawco/core/browser";
import { isBrowserKey } from "@cawco/core/browser";
import { deliverableKind } from "@cawco/core/deliverables";
import { blockFile } from "@cawco/core/inline-blocks";
import type { PreviewSource } from "@cawco/core/preview/protocol";
import type { InstanceRow } from "@cawco/core/protocol";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import { transcriptWords } from "@cawco/core/words/transcript";
import { ElysiaStatus, problem } from "elysia";
import { graphBuildOf } from "./artifacts/served";
import { timedShowStep } from "./artifacts/service";
import type { PageFrom, WorkFolder } from "./artifacts/shapes";
import type { ClosureContext } from "./closure-context";
import type { ArtifactRow } from "./db/artifacts";
import { artifactOrigin, projectOrigin } from "./db/previews";
import type { PageSources } from "./decision-page";
import { buildDecisionPage } from "./decision-page";
import type {
  ArtifactNamed,
  BuiltProgram,
  ImageRead,
} from "./decision-program";
import { buildProgram, PROGRAM_FILE } from "./decision-program";
import {
  blockFolder,
  isBlockProgram,
  pageSourceKept,
  pageSourcePaths,
} from "./kept-blocks";
import { sessionLabel } from "./labels";
import { type MediaSource, mediaSourceOf } from "./media-parts";
import type { PageBuilt, PageFolderProblem } from "./page-problems";
import type { PreviewTarget } from "./preview";
import { previewFrame, previewTargets, shownArtifact } from "./preview";
import { servedByMachine } from "./preview-machine";
import type { OpenPassed, OpenStop } from "./preview-stops";
import {
  changeFolderFiles,
  filesThere,
  folderFileRaw,
  IMAGE_TYPES,
  readFolderFile,
} from "./project-folder";

/**
 * A decision page to show (Projects spec §5.8): `decisions/<page>/` in the
 * session's project folder. The hub builds it (decision-page.ts) from a
 * `page.html`: with `dir`, the one in that work folder at its place (`at`,
 * the session's own by default), read as the place's own sessions read
 * it; else the one in `decisions/<page>/` (Caw's, written with folder_write),
 * else the page already published there is shown as it is. The built
 * `index.html` is committed by the session; a revision is another commit at
 * the same place, so the canvas and its picks stay.
 */
/**
 * A work folder's files as its place's own sessions read them, by path in
 * it, or why they weren't read, in a sentence ({@link workFiles}).
 */
type WorkRead =
  | { dir: string; files: ReadonlyMap<string, Uint8Array> }
  | { dir: string; unread: string };

/**
 * Where a program's Images are read from: its work folder's files, the
 * project's folder, and on a revision the pictures its page shows and the
 * machine each absolute one is read on. A kept block's files (`block`,
 * tsk-330) are pictures, clips and sounds, a relative one in its session's
 * project's folder (core inline-blocks.ts `blockFile`).
 */
interface ImageAt {
  block?: { projectId: string | null };
  inFolder?: true;
  readOn?: ((file: string) => string | undefined) | undefined;
  shown?: ReadonlyMap<string, string> | undefined;
  work?: WorkRead | undefined;
}

/** An Image's file as it is copied into its page, and its size. */
interface ImageFile {
  size: number;
  source: MediaSource;
}

export type ArtifactPagesContext = Pick<
  ClosureContext,
  | "artifactSessions"
  | "artifacts"
  | "board"
  | "db"
  | "decisionsChanged"
  | "machineFiles"
  | "machineName"
  | "previewListeners"
  | "previewService"
  | "previewUnavailable"
  | "readMachineMedia"
  | "streams"
>;

export const createArtifactPages = (ctx: ArtifactPagesContext) => {
  /**
   * The project whose origin serves artifact `id` (preview.ts `originOf`):
   * a project's page, served there whichever session holds it or none;
   * undefined for anything else, served on its session's origin.
   */
  const pageProject = (id: string): string | undefined => {
    const row = ctx.db.artifacts.get(id);
    return row?.kind === "page" &&
      row.projectId !== null &&
      row.heldFor === null
      ? row.projectId
      : undefined;
  };

  /**
   * Whether page `id` runs code that isn't CawCo's (artifacts service
   * `runsCode`): an HTML page, or a decision page that shows a design graph.
   * It stands on an origin of its own ({@link embedKeyOf}), as a machine's
   * preview does, and no other page of its project or session shares its
   * origin, so none reaches its window before its overlay runs (core
   * page-writes.ts). Any other decision page runs CawCo's host alone, and
   * stays on its project's origin, or its session's.
   */
  const runsCode = (id: string): boolean => ctx.artifacts.runsCode(id);

  /** The key of the origin artifact `id` shares with its project's or its session's others; undefined for one neither holds. */
  const sharedKeyOf = (id: string): string | undefined => {
    const project = pageProject(id);
    return project
      ? projectOrigin(project)
      : (ctx.db.artifacts.get(id)?.instanceId ?? undefined);
  };

  /** The key of the origin that serves artifact `id` (preview.ts `originOf`): its own where it runs code ({@link runsCode}), else the one it shares ({@link sharedKeyOf}). */
  const originKeyOf = (id: string): string | undefined =>
    runsCode(id) ? embedKeyOf(id) : sharedKeyOf(id);

  /**
   * The key of the origin a frame of what the hub itself serves (a page, a
   * canvas, a browser's) loads in session `instanceId`'s panel: a page's own
   * where it runs code ({@link runsCode}), a project's page its project's,
   * anything else the panel's session's.
   */
  const hubKeyOf = (instanceId: string, id: string): string | undefined => {
    if (runsCode(id)) {
      return embedKeyOf(id);
    }
    const project = pageProject(id);
    return project ? projectOrigin(project) : instanceId;
  };

  /** A session's artifacts by id, newest first: what a preview frame lists (its panel's menu). */
  const artifactIds = (instanceId: string): string[] =>
    ctx.db.artifacts.idsOfInstance(instanceId);

  /**
   * What serves the artifact `target` shows, as its row names it now (a
   * frame never keeps its own copy); none once the row is gone.
   */
  const sourceOf = (target: PreviewTarget): PreviewSource | undefined =>
    ctx.db.artifacts.get(target.artifact.id)?.source;

  /** A browser artifact's key, its page (core `ArtifactKind`) on its session's machine; null for any other. */
  const browserKeyOf = (target: PreviewTarget): BrowserKey | null => {
    const source = sourceOf(target);
    return source && "page" in source && isBrowserKey(source.page)
      ? source.page
      : null;
  };

  /** Whether the hub serves what `target` shows itself (a page, a canvas, a browser's), as its row names it now; false once the row is gone. */
  const hubShows = (target: PreviewTarget): boolean => {
    const source = sourceOf(target);
    return source !== undefined && "page" in source;
  };

  /**
   * The origin a frame of `target` loads, its listener started when it has
   * none: a machine's preview (a dev server, a folder, a sheet) on its
   * artifact's own origin ({@link embedKeyOf}), whichever panel, tab or
   * decision card shows it, so no two artifacts ever share one; a page that
   * runs code on its own too ({@link runsCode}); a project's other decision
   * pages on its project's; anything else the hub serves on session `instanceId`'s, by
   * its id. Null only when every port of the range is
   * taken, which the open that showed it already said.
   */
  const frameAddress = (instanceId: string, target: PreviewTarget) => {
    const address = frameOrigin(instanceId, target);
    return address instanceof ElysiaStatus ? null : address;
  };
  /** {@link frameAddress}, or the listeners' refusal. */
  const frameOrigin = (instanceId: string, target: PreviewTarget) => {
    const key = hubShows(target)
      ? hubKeyOf(instanceId, target.artifact.id)
      : embedKeyOf(target.artifact.id);
    if (key === undefined) {
      return problem(409, {
        code: "preview-artifact-gone",
        detail: `${target.artifact.name} is gone, so no origin serves it.`,
      });
    }
    return ctx.previewListeners.address(key);
  };

  /**
   * The key of artifact `id`'s own preview origin: the one its row points
   * at now (schema.ts `artifacts.origin`); undefined once the hub doesn't
   * hold it.
   */
  const embedKeyOf = (id: string): string | undefined => {
    const origin = ctx.db.artifacts.get(id)?.origin;
    return origin === undefined ? undefined : artifactOrigin(origin);
  };

  /** The key of the origin a frame of `target` in session `instanceId`'s panel loads ({@link frameOrigin}'s); undefined for an artifact the hub no longer holds. */
  const frameKey = (
    instanceId: string,
    target: PreviewTarget
  ): string | undefined =>
    hubShows(target)
      ? hubKeyOf(instanceId, target.artifact.id)
      : embedKeyOf(target.artifact.id);

  /**
   * The address a frame told to every screen carries (the board, a panel's
   * stream): its origin's, its listener started, while that origin holds a
   * port (preview.ts `holds`: a screen follows its session, a frame of it
   * is open, its project is kept); else the one its listener
   * still stands on, or none. A screen that follows the session, or opens
   * the artifact, takes one then ({@link frameAddress}).
   */
  const toldAddress = (instanceId: string, target: PreviewTarget) => {
    const key = frameKey(instanceId, target);
    if (key === undefined) {
      return null;
    }
    return ctx.previewListeners.holds(key)
      ? frameAddress(instanceId, target)
      : ctx.previewListeners.bound(key);
  };

  /**
   * Session `instanceId`'s frame of `target` (its open panel's, or an
   * artifact's own tab's): what it shows, on the origin that serves it,
   * opened for the tab that asks (`open`), else as told to every screen
   * ({@link toldAddress}).
   */
  const shownFrame = (
    instanceId: string,
    target: PreviewTarget,
    open: boolean
  ) =>
    previewFrame(
      instanceId,
      "open",
      target,
      sourceOf(target),
      open ? frameAddress(instanceId, target) : toldAddress(instanceId, target),
      artifactIds(instanceId),
      ctx.artifacts.stageFor(target.artifact.id),
      pageProject(target.artifact.id),
      ctx.previewUnavailable(ctx.db.artifacts.get(target.artifact.id)),
      graphOf(target.artifact.id)
    );
  /** The build the hub draws artifact `id` from, for its frame (served.ts `graphBuildOf`). */
  const graphOf = (id: string): string | null => {
    const row = ctx.db.artifacts.get(id);
    return row ? graphBuildOf(row) : null;
  };

  const publishPreview = (
    instanceId: string,
    state: "open" | "closed",
    target: PreviewTarget
  ) => {
    const source = sourceOf(target);
    const frame = previewFrame(
      instanceId,
      state,
      target,
      source,
      state === "open" ? toldAddress(instanceId, target) : null,
      artifactIds(instanceId),
      ctx.artifacts.stageFor(target.artifact.id),
      pageProject(target.artifact.id),
      state === "open"
        ? ctx.previewUnavailable(ctx.db.artifacts.get(target.artifact.id))
        : null,
      graphOf(target.artifact.id)
    );
    ctx.streams.sequence(instanceId, frame);
    ctx.artifactSessions.moved({ kind: "shown", instanceId });
    // A project's decision page is read by the project's sessions, some of
    // which follow no session's stream: the board carries every open
    // preview, so every dashboard hears it there too.
    ctx.board.listMoved("previews");
    return frame;
  };

  /**
   * Session `instanceId`'s panel shows nothing now. What it showed goes on
   * being served on its own origin, for its own tab and the decision cards
   * that show it, for as long as that artifact lasts (preview-service.ts `end`).
   */
  const closePreview = (
    instanceId: string
  ): { instanceId: string; state: "closed" } => {
    const target = previewTargets.get(instanceId);
    if (target) {
      previewTargets.delete(instanceId);
      ctx.db.artifacts.unshow(instanceId);
      publishPreview(instanceId, "closed", target);
    }
    return { instanceId, state: "closed" };
  };

  /**
   * A session ended: its preview closes, its preview origin's port is free
   * again, and every pass its browser was given (`artifact_browse`) is gone.
   * Each artifact it made or showed keeps its own origin
   * (preview-service.ts `end`): a preview handed up outlives its maker.
   */
  const endPreviews = (instanceId: string): void => {
    closePreview(instanceId);
    newestShow.delete(instanceId);
    ctx.db.previewPasses.revoke({ instanceId });
    ctx.previewListeners.release(instanceId);
  };

  /**
   * Session `from` goes on as `to`, its artifacts and what its panel shows
   * `to`'s in the database already (db/owned-rows.ts): `to`'s panel shows it,
   * the same show, unless it shows something of its own. `from`'s closes.
   */
  const previewsGoOn = (from: string, to: string): void => {
    const target = previewTargets.get(from);
    if (!target) {
      return;
    }
    previewTargets.delete(from);
    newestShow.delete(from);
    publishPreview(from, "closed", target);
    if (!previewTargets.has(to)) {
      previewTargets.set(to, target);
      publishPreview(to, "open", target);
    }
  };

  /** The newest show begun for each session's panel ({@link openPreview}). */
  const newestShow = new Map<string, symbol>();
  /**
   * Begins a show in session `instanceId`'s panel: whether the panel is still
   * its own once its machine is reached. A show has it until a newer one
   * begins; a re-show (`again`), while the panel shows what it did.
   */
  const beginShow = (instanceId: string, again: boolean): (() => boolean) => {
    if (again) {
      const shown = previewTargets.get(instanceId)?.artifact.id;
      return () => previewTargets.get(instanceId)?.artifact.id === shown;
    }
    const turn = Symbol(instanceId);
    newestShow.set(instanceId, turn);
    return () => newestShow.get(instanceId) === turn;
  };

  /**
   * Makes artifact `row` what session `instanceId`'s panel shows: a
   * machine's preview reached on its own origin first, its listener
   * started for what the row names (preview-service.ts `reach`), so a
   * refusal is the open's; the intent kept in the database so a hub restart
   * serves it still, and the "open" published at a new revision. A show
   * (`again` false) is a new show, which opens the panel again in a tab
   * that closed it (dashboard preview/closed-here.ts); `again`, an update's
   * re-show of what the panel shows already keeps its show, and a tab that
   * closed it stays closed. Reaching a machine takes seconds, and the panel
   * may go on meanwhile: the newest show begun has it, so one a newer show
   * passed publishes nothing (`passed`), nor does a re-show of what the
   * panel no longer shows.
   */
  const openPreview = async (
    instanceId: string,
    asked: ArtifactRow,
    again = false
  ): Promise<
    | { ok: true; frame: ReturnType<typeof previewFrame> }
    | { ok: false; error: string; stop: OpenPassed | OpenStop }
  > => {
    // As its row stands now: an opening of its held version moved its origin
    // (`handOrigin`) after the caller read it.
    const row = ctx.db.artifacts.get(asked.id);
    if (!row) {
      return {
        ok: false,
        error: `${asked.name} is gone, so no origin serves it.`,
        stop: { kind: "closed" },
      };
    }
    const artifact = shownArtifact(row);
    const before = previewTargets.get(instanceId);
    const target: PreviewTarget = {
      artifact,
      revision: crypto.randomUUID(),
      show:
        again && before?.artifact.id === artifact.id
          ? before.show
          : crypto.randomUUID(),
    };
    // Its origin first (a machine's preview its artifact's own, a project's
    // page its project's): with every port of the range taken it is not
    // shown.
    const origin = frameOrigin(instanceId, target);
    if (origin instanceof ElysiaStatus) {
      return {
        ok: false,
        error: origin.response.detail,
        stop: { kind: "origin", problem: origin },
      };
    }
    const stands = beginShow(instanceId, again);
    if (servedByMachine(row) && graphBuildOf(row) === null) {
      const reached = await timedShowStep("reach", artifact, instanceId, () =>
        ctx.previewService.reach(row)
      );
      if (!reached.ok) {
        return { ok: false, error: reached.error, stop: reached.stop };
      }
      if (!stands()) {
        return {
          ok: false,
          error: artifactToolWords.showPassed(artifact.title || artifact.name),
          stop: { kind: "passed" },
        };
      }
    }
    previewTargets.set(instanceId, target);
    ctx.db.artifacts.show(
      instanceId,
      artifact.id,
      target.revision,
      target.show
    );
    const frame = await timedShowStep("publish", artifact, instanceId, () =>
      publishPreview(instanceId, "open", target)
    );
    return { ok: true, frame };
  };

  /** A file of the project folder's, or undefined when it is not there. */
  const folderText = async (projectId: string, path: string) => {
    const file = await readFolderFile(projectId, path);
    if (file instanceof ElysiaStatus) {
      return file.status === 404 ? undefined : file;
    }
    return file.content;
  };

  /** page.html in the project folder's `decisions/<page>/`, and what it names there; undefined when it has none. */
  const folderPageSources = async (origin: {
    projectId: string;
    folder: string;
  }) => {
    const source = await folderText(
      origin.projectId,
      `${origin.folder}/page.html`
    );
    if (source === undefined || source instanceof ElysiaStatus) {
      return source;
    }
    const read: { source: string; sources: PageSources } = {
      source,
      sources: {
        mockup: (id) =>
          folderText(origin.projectId, `${origin.folder}/mockups/${id}.html`),
        // The folder takes text only: its pages show the kit's stills.
        image: () => Promise.resolve(undefined),
      },
    };
    return read;
  };

  /**
   * Every file of work folder `work`, by its path in it, read as its
   * place's own sessions read them (place-reads.ts `folderAt`,
   * design-files.ts); or why not, in a sentence.
   */
  const workFiles = async (work: WorkFolder): Promise<WorkRead> => {
    const files = await ctx.machineFiles.folder(work.reader, work.dir);
    return Array.isArray(files)
      ? {
          dir: work.dir,
          files: new Map(files.map((file) => [file.path, file.bytes])),
        }
      : { dir: work.dir, unread: files.response.detail };
  };

  /** page.html in work folder `work` and what it names beside it; a refusal when its folder or page.html can't be read. */
  const workPageSources = (work: WorkRead) => {
    if ("unread" in work) {
      return problem(404, {
        code: "page-source-missing",
        detail: work.unread,
      });
    }
    const text = (path: string) => {
      const bytes = work.files.get(posix.normalize(path));
      return bytes && Buffer.from(bytes).toString("utf8");
    };
    const source = text("page.html");
    if (source === undefined) {
      return problem(404, {
        code: "page-source-missing",
        detail: `${posix.join(work.dir, "page.html")} is not there; write the page as page.html in that folder, from the skill's kit/page.html.`,
      });
    }
    const found: { source: string; sources: PageSources } = {
      source,
      sources: {
        mockup: (id) => Promise.resolve(text(`mockups/${id}.html`)),
        image: (path) => {
          const bytes = work.files.get(posix.normalize(path));
          const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
          const mediaType = IMAGE_TYPES[extension];
          return Promise.resolve(
            bytes && mediaType ? { bytes, mediaType } : undefined
          );
        },
      },
    };
    return found;
  };

  /** page.html and what it names in session `row`'s project's folder at `folder`; undefined outside a project. */
  const inFolder = (row: InstanceRow, folder: string) =>
    row.projectId
      ? folderPageSources({ projectId: row.projectId, folder })
      : undefined;

  /** Inline HTML names nothing beside it: no mockups, no images but the kit's. */
  const inlineSources: PageSources = {
    mockup: () => Promise.resolve(undefined),
    image: () => Promise.resolve(undefined),
  };

  /** page.html and what it names, for `from` (its work folder's files read already, `work`); or the page already published, or why neither. */
  const artifactPageSources = async (
    row: InstanceRow,
    folder: string,
    from: { html: string } | { work: WorkFolder } | { folder: true },
    work: WorkRead | undefined
  ) => {
    if ("html" in from) {
      const inline: { source: string; sources: PageSources } = {
        source: from.html,
        sources: inlineSources,
      };
      return inline;
    }
    const read = work ? workPageSources(work) : await inFolder(row, folder);
    if (read) {
      return read;
    }
    const published =
      row.projectId && "folder" in from
        ? await folderText(row.projectId, `${folder}/index.html`)
        : undefined;
    if (published instanceof ElysiaStatus) {
      return published;
    }
    if (published !== undefined) {
      const kept: { html: string; program?: BuiltProgram } = {
        html: published,
      };
      return kept;
    }
    return row.projectId && "folder" in from
      ? problem(404, {
          code: "page-unpublished",
          detail: `${folder}/ has no page.html or published page yet; pass dir with your work folder, or write ${folder}/page.html into the project's folder.`,
        })
      : problem(400, {
          code: "page-source-unnamed",
          detail:
            "A page takes html, or dir with your work folder that holds page.html.",
        });
  };

  /** The most one Image's file may hold. Our bound: a page's pictures load with it. */
  // @limit measured: the largest update of a canvas artifact is 572 KiB, an upper bound for one image (artifact_updates on build-box, 2026-11-26)
  const IMAGE_LIMIT = 2 * 1024 * 1024;

  /** Why an Image's file wasn't read: its machine (`machine`, null for the session's own) not connected or not answering. */
  const machineAway = (
    away: "offline" | "timeout",
    machine: string | null
  ): string => {
    const subject = machine
      ? `${ctx.machineName(machine)}, where its file is,`
      : "your machine";
    return away === "offline"
      ? `${subject} is not connected.`
      : `${subject} didn't answer.`;
  };

  /** A relative Image `file` in its work folder's files, or why it isn't there, in a sentence. */
  const workImage = (file: string, at: ImageAt): ImageFile | string => {
    const { work } = at;
    if (!work) {
      return at.inFolder
        ? "the project's folder keeps text only: name the picture by its absolute path on your machine."
        : "a file beside the program needs your work folder: publish with dir, or name the picture by its absolute path.";
    }
    if ("unread" in work) {
      return work.unread;
    }
    const bytes = work.files.get(posix.normalize(file));
    return bytes
      ? {
          size: bytes.byteLength,
          source: { bytes, mediaType: Bun.file(file).type },
        }
      : `${posix.join(work.dir, file)} is not in its work folder.`;
  };

  /** A kept block's file named by its path `path` in its session's project's folder, or why it can't be read there, in a sentence. */
  const blockFolderFile = async (
    file: string,
    path: string,
    projectId: string | null
  ): Promise<ImageFile | string> => {
    if (!projectId) {
      return transcriptWords.blockFileNoProject(file);
    }
    // Copied off the disk as it reads: no size bounds it.
    const found = await folderFileRaw(
      projectId,
      path,
      Number.POSITIVE_INFINITY
    );
    return found instanceof ElysiaStatus
      ? found.response.detail
      : {
          size: found.size,
          source: { file: found.real, mediaType: Bun.file(path).type },
        };
  };

  /** An Image's file as it stands where its name points, or why it can't be read there, in a sentence. */
  const imageFile = async (
    row: InstanceRow,
    file: string,
    at: ImageAt
  ): Promise<ImageFile | string> => {
    const named = at.block ? blockFile(file) : null;
    if (named?.on === "folder") {
      return blockFolderFile(file, named.path, at.block?.projectId ?? null);
    }
    if (!file.startsWith("/")) {
      return workImage(file, at);
    }
    // An absolute path names a file on one machine: a revision's on the machine its picture is on (kinds/page.ts `revisionReadsOn`).
    const machine = at.readOn ? at.readOn(file) : row.machineId;
    if (!machine) {
      return "the page doesn't know which machine its file is on: name the picture by its absolute path on your machine.";
    }
    const read = await mediaSourceOf((range) =>
      ctx.readMachineMedia(machine, file, range)
    );
    if (read === "offline" || read === "timeout") {
      return machineAway(read, machine === row.machineId ? null : machine);
    }
    return "refused" in read ? read.refused : read;
  };

  /** A decision page's program in `folder`, else a kept block's of its name (kept-blocks.ts); undefined for neither. */
  const folderProgram = async (projectId: string, folder: string) =>
    (await folderText(projectId, `${folder}/${PROGRAM_FILE}`)) ??
    (await folderText(
      projectId,
      `${blockFolder(posix.basename(folder))}/${PROGRAM_FILE}`
    ));

  /**
   * A decision page's program, for `from`: given inline, its work folder's
   * page.oui (its files read already, `work`), or the project folder's
   * `decisions/<name>/page.oui` (Caw's); undefined when `from` holds none,
   * and the page is HTML.
   */

  const programFrom = async (
    row: InstanceRow,
    folder: string,
    from: PageFrom,
    work: WorkRead | undefined
  ) => {
    if ("program" in from) {
      const given: ImageAt & { text: string } = {
        text: from.program,
        work,
        shown: from.shown,
        readOn: from.readOn,
      };
      return given;
    }
    if ("work" in from) {
      const program =
        work && "files" in work ? work.files.get(PROGRAM_FILE) : undefined;
      const inWork: (ImageAt & { text: string }) | undefined = program
        ? { text: Buffer.from(program).toString("utf8"), work }
        : undefined;
      return inWork;
    }
    if ("folder" in from && row.projectId) {
      const text = await folderProgram(row.projectId, folder);
      if (text === undefined || text instanceof ElysiaStatus) {
        return text;
      }
      const kept: ImageAt & { text: string } = { text, inFolder: true };
      return kept;
    }
  };

  /**
   * An Image's file: an absolute path on the session's machine (on a
   * revision, the machine its picture was read on), or one in the work
   * folder the program came from, read at its place; a picture the page
   * shows whose file no longer stands there (its folder gone, its machine
   * away) is the one the page keeps (artifacts/shapes.ts `PageFrom`).
   */
  const programImage = async (
    row: InstanceRow,
    file: string,
    at: ImageAt
  ): Promise<ImageRead> => {
    const read = await imageFile(row, file, at);
    const kept = at.shown?.get(file);
    if (typeof read === "string" && kept) {
      return { source: { file: kept, mediaType: Bun.file(kept).type } };
    }
    if (typeof read === "string") {
      return { problem: read };
    }
    // A kept block's clip or sound is copied whatever its size, a part at
    // a time (media-parts.ts); its pictures are held to a page's.
    const kind = deliverableKind(file);
    if (at.block && (kind === "video" || kind === "audio")) {
      return { source: read.source };
    }
    return read.size > IMAGE_LIMIT
      ? {
          problem: `it is ${Math.round(read.size / 1024)} KiB; a picture on a page is ${IMAGE_LIMIT / 1024 / 1024} MiB at most.`,
        }
      : { source: read.source };
  };

  /**
   * Page `name`'s source kept in its project's folder (kept-blocks.ts
   * `pageSourceKept`): a decision page's program or built page under
   * `decisions/<name>/`, a block's program under `artifacts/<name>/`, its
   * other forms taken out so the folder holds one; one commit by the
   * session, none when the folder holds it already. What stands there
   * goes whether or not it reads.
   */
  const keepPage = async (
    row: InstanceRow,
    name: string,
    page: { html: string; program?: string }
  ): Promise<PageFolderProblem | undefined> => {
    const { projectId } = row;
    if (!projectId) {
      return;
    }
    const { keep, drop } = pageSourceKept(name, page);
    const block = isBlockProgram(page.program);
    const [kept, deletes] = await Promise.all([
      folderText(projectId, keep.path),
      filesThere(projectId, drop),
    ]);
    if (deletes instanceof ElysiaStatus) {
      return deletes;
    }
    if (kept === keep.content && deletes.length === 0) {
      return;
    }
    const changed = await changeFolderFiles(
      projectId,
      { writes: kept === keep.content ? [] : [keep], deletes },
      {
        author: { name: sessionLabel(row).name },
        message: `${block ? "artifacts" : "decisions"}: ${name}`,
      }
    );
    if (changed instanceof ElysiaStatus) {
      return changed;
    }
    ctx.decisionsChanged(projectId);
  };

  /**
   * Page `name`'s source taken out of project `projectId`'s folder in one
   * commit by the session (artifacts/service.ts `dropPage`): whichever of
   * its program and built page the folder holds, whether or not it reads;
   * none when it holds neither.
   */
  const dropPage = async (
    row: InstanceRow,
    projectId: string,
    name: string
  ): Promise<PageFolderProblem | undefined> => {
    const deletes = await filesThere(projectId, pageSourcePaths(name));
    if (deletes instanceof ElysiaStatus) {
      return deletes;
    }
    if (deletes.length === 0) {
      return;
    }
    const changed = await changeFolderFiles(
      projectId,
      { writes: [], deletes },
      {
        author: { name: sessionLabel(row).name },
        message: `pages: ${name} deleted`,
      }
    );
    if (changed instanceof ElysiaStatus) {
      return changed;
    }
    ctx.decisionsChanged(projectId);
  };

  /** A decision page built from its program, its Images read where `program` says they are. */
  const builtProgram = async (
    row: InstanceRow,
    program: ImageAt & { text: string },
    artifact: ArtifactNamed
  ) => {
    const at: ImageAt = isBlockProgram(program.text)
      ? { ...program, block: { projectId: row.projectId ?? null } }
      : program;
    const built = await buildProgram(
      program.text,
      (file) => programImage(row, file, at),
      artifact,
      ctx.db.decides.kinds()
    );
    if (built instanceof ElysiaStatus) {
      return built;
    }
    const page: { html: string; program?: BuiltProgram } = {
      html: built.html,
      program: built,
    };
    return page;
  };

  /** A page built from `from` (artifacts/service.ts `ArtifactServiceDeps.page`), its project's folder untouched ({@link keepPage} keeps it there). */
  const buildArtifactPage = async (
    row: InstanceRow,
    name: string,
    from: PageFrom,
    artifact: ArtifactNamed
  ): Promise<PageBuilt> => {
    const folder = `decisions/${name}`;
    const work =
      "work" in from && from.work ? await workFiles(from.work) : undefined;
    const program = await programFrom(row, folder, from, work);
    if (program instanceof ElysiaStatus) {
      return program;
    }
    if (program) {
      return await builtProgram(row, program, artifact);
    }
    if ("program" in from) {
      return problem(400, {
        code: "page-program-missing",
        detail: "A program is required.",
      });
    }
    const read = await artifactPageSources(row, folder, from, work);
    if (read instanceof ElysiaStatus || !("source" in read)) {
      return read;
    }
    const built = await buildDecisionPage(read.source, read.sources);
    if (built instanceof ElysiaStatus) {
      return built;
    }
    if ("problem" in built) {
      return problem(422, { code: "page-unbuilt", detail: built.problem });
    }
    const page: { html: string; program?: BuiltProgram } = {
      html: built.html,
    };
    return page;
  };

  return {
    pageProject,
    runsCode,
    originKeyOf,
    sharedKeyOf,
    browserKeyOf,
    embedKeyOf,
    frameKey,
    shownFrame,
    publishPreview,
    closePreview,
    endPreviews,
    previewsGoOn,
    openPreview,
    folderText,
    keepPage,
    dropPage,
    buildArtifactPage,
  };
};
