import {
  ARTIFACT_PICTURE,
  PICTURE_VIEW,
  type PictureAsk,
} from "@cawco/core/artifact-picture";
import {
  ARTIFACT_FIND,
  type AskedElement,
  type ElementsFound,
  type FindAsk,
} from "@cawco/core/element-asks";
import { isRecord } from "@cawco/core/is-record";
import {
  placeAtLink,
  previewEnterUrl,
  previewRoute,
} from "@cawco/core/preview/routes";
import type { InstanceRow } from "@cawco/core/protocol";
import { designOf, designPages } from "@cawco/core/stage";
import { secondsOf } from "@cawco/core/time";
import { withoutUndefined } from "@cawco/core/without-undefined";
import { artifactWords } from "@cawco/core/words/artifacts";
import { CONTROL_WORKSPACE_SAVE } from "@cawco/core/workspace/controls";
import { ElysiaStatus, problem } from "elysia";
import { problemResponse } from "elysia/error";
import type { Browsed } from "./artifacts/shapes";
import { dashboardUrl } from "./dashboard-url";
import type { ArtifactRow } from "./db/artifacts";
import type { HubContext } from "./hub-context";
import { awayProblem, silentProblem } from "./machine-answers";
import { mintPictureTicket, mintSessionTicket } from "./preview-access";
import { isFolderRow, servedByMachine } from "./preview-machine";
import { unreachable } from "./unreachable";

const NOT_NAME = /[^a-z0-9]+/gu;
const NAME_ENDS = /^-+|-+$/gu;
const NAME_TAIL = /-+$/u;

export type PreviewBrowseContext = Pick<
  HubContext,
  | "artifacts"
  | "db"
  | "embedKeyOf"
  | "machineCalls"
  | "machineName"
  | "originKeyOf"
  | "ownMachineId"
  | "previewListeners"
  | "registry"
  | "sessionWorkspace"
>;

/**
 * Where artifact `row` opens in a browser of its own, a path on the origin
 * that serves it: a page or a canvas at its own place there, a design
 * folder at its first page (core stage.ts `designPages`: its graph's shell
 * shows a page only when a graph reaches it), a machine's component or
 * preview at the page its agent named, else its root. The person's own tab
 * (`GET /api/artifacts/:artifact/tab`) and a session's `artifact_browse`
 * open it here alike.
 */
export const ownPlace = (row: ArtifactRow): string => {
  if (row.kind === "page" || row.kind === "canvas") {
    return `/__cawco/${row.kind}/${row.id}/`;
  }
  const design = designOf(row);
  if (design) {
    return designPages(design).path;
  }
  return ("path" in row.source ? row.source.path : undefined) ?? "/";
};

export const createPreviewBrowse = (ctx: PreviewBrowseContext) => {
  /**
   * A decision page's Diagram opened as a canvas (its "Open as canvas"): a
   * canvas artifact in the page's session's panel drawn from the Diagram's
   * Mermaid, named after the page and the Diagram's statement, so opening
   * the same one again redraws that canvas. The person's, from the page.
   */
  const openDiagramAsCanvas = async (
    request: Request,
    instanceId: string,
    artifactId: string
  ): Promise<Response> => {
    if (request.method !== "POST") {
      return problemResponse(
        {
          status: 405,
          code: "open-canvas-post",
          detail: "Open a canvas with a POST.",
        },
        { allow: "POST" }
      );
    }
    const page = ctx.db.artifacts.get(artifactId);
    if (
      page?.kind !== "page" ||
      ctx.artifacts.program(artifactId) === undefined
    ) {
      return problemResponse({
        status: 409,
        code: "only-decision-pages-diagram",
        detail: "Only a decision page's Diagram opens as a canvas.",
      });
    }
    const body: unknown = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.mermaid !== "string" ||
      !body.mermaid.trim()
    ) {
      return problemResponse({
        status: 400,
        code: "name-diagrams-mermaid-draw",
        detail: "Name the Diagram's Mermaid to draw.",
      });
    }
    const of =
      typeof body.from === "string"
        ? body.from.toLowerCase().replaceAll(NOT_NAME, "-")
        : "diagram";
    const name = `${page.name}-${of}`
      .replaceAll(NAME_ENDS, "")
      // @limit external: a DNS label, 63 characters (RFC 1035 §2.3.4)
      .slice(0, 63)
      .replace(NAME_TAIL, "");
    const made = await ctx.artifacts.create(instanceId, {
      kind: "canvas",
      name,
      does: "draw",
      ask: "Draw over the diagram",
      title: artifactWords.diagramTitle(page.title),
      mermaid: body.mermaid,
    });
    if (made instanceof ElysiaStatus) {
      return problemResponse({
        status: made.status,
        code: made.response.code,
        detail: made.response.detail,
      });
    }
    return Response.json({ id: made.id, name: made.name }, { status: 201 });
  };

  /**
   * The origin that serves artifact `row` to a browser of its own, by its
   * key, its listener started when it has none, and its address there: a
   * page or a canvas on the origin that serves it, a machine's component or
   * preview on its embed origin ({@link embedKeyOf}), a design folder there
   * at its first page, with each direction's (core stage.ts `designPages`). Refused when no
   * session or machine holds it, or every preview port is taken.
   */
  const browsedOrigin = (row: ArtifactRow) => {
    const owner = ctx.originKeyOf(row.id);
    if (!owner) {
      return problem(404, {
        code: "browse-unheld",
        detail: `No session holds ${row.name} now.`,
      });
    }
    if (row.kind === "page" || row.kind === "canvas") {
      const address = ctx.previewListeners.address(owner);
      return address instanceof ElysiaStatus
        ? address
        : { key: owner, address, path: ownPlace(row) };
    }
    const key = ctx.embedKeyOf(row.id);
    const served = servedByMachine(row) || isFolderRow(row) ? row : undefined;
    if (!served || key === undefined) {
      return problem(409, {
        code: "browse-unserved",
        detail: `${row.name} is served by no machine now, so it has no address to open.`,
      });
    }
    const address = ctx.previewListeners.address(key);
    if (address instanceof ElysiaStatus) {
      return address;
    }
    // A design folder opens on its page, as its stage serves it, each
    // direction's page named beside it.
    const design = designOf(row);
    return design
      ? { key, address, ...designPages(design) }
      : { key, address, path: ownPlace(served) };
  };

  /**
   * The way into artifact `row` for a browser that is not the person's: the
   * origin that serves it ({@link browsedOrigin}), its path there, and the
   * origins a one-time ticket into it opens (preview-access.ts), that one
   * and a decision page's embeds alone. A decision page's
   * Preview of a dev server or a sheet stands on an embed origin of its own
   * (preview-server/serve.ts `servePage`), as its Preview of a page does;
   * its Canvas stands on the page's own.
   */
  const wayInto = (row: ArtifactRow) => {
    const origin = browsedOrigin(row);
    if (origin instanceof ElysiaStatus) {
      return origin;
    }
    const { key, address, path } = origin;
    const directions = "directions" in origin ? origin.directions : undefined;
    const embeds = Object.entries(
      ctx.artifacts.programServed(row.id)?.media ?? {}
    ).flatMap(([, held]) => {
      const own =
        held?.kind === "preview" ||
        held?.kind === "component" ||
        held?.kind === "page"
          ? ctx.embedKeyOf(held.id)
          : undefined;
      return own === undefined ? [] : [own];
    });
    return { address, path, directions, scope: [key, ...embeds] };
  };

  /**
   * `draw` run on the hub machine's own browser opening artifact `row`, at
   * its state's `link` when one is named, on its preview origin here on
   * loopback: entered with a ticket good for that artifact and that one load
   * (preview-access.ts `mintPictureTicket`), whether or not session
   * `instance`, whose artifact it is, still runs; its pass goes as `draw`
   * ends.
   */
  const drawnHere = async <T>(
    instance: InstanceRow,
    row: ArtifactRow,
    draw: (url: string) => Promise<T>,
    link?: string
  ) => {
    const way = wayInto(row);
    if (way instanceof ElysiaStatus) {
      return way;
    }
    const entry = mintPictureTicket(instance.id, way.path, way.scope);
    try {
      return await draw(
        previewEnterUrl(
          ctx.previewListeners.loopback(way.address.port),
          entry.ticket,
          link === undefined ? way.path : placeAtLink(way.path, link)
        )
      );
    } finally {
      ctx.db.previewPasses.revoke({ id: entry.pass });
    }
  };

  /**
   * Where session `instance`'s own browser opens artifact `row`
   * (`artifact_browse`) ({@link wayInto}): a page or a canvas at its own
   * address on the origin that serves it, a component or a preview on an
   * embed origin of its own, entered once on that origin (host mode's name,
   * else its own port on the host the hub's links name). The url stands
   * whatever port the origin moves to: loaded on a port its origin no
   * longer holds, its entry is sent on to where the origin stands now, and
   * the pass it sets follows the artifact's page there (preview.ts
   * `movedOn`), as the person's tab goes to the artifact's own tab.
   */
  const browseAt = (instance: InstanceRow, row: ArtifactRow) => {
    const way = wayInto(row);
    if (way instanceof ElysiaStatus) {
      return way;
    }
    const { address, path, directions, scope } = way;
    const entry = mintSessionTicket(instance.id, scope);
    const origin =
      address.origin ??
      previewRoute(address, new URL(dashboardUrl(ctx.registry)))?.origin;
    if (!origin) {
      return problem(503, {
        code: "browse-unnamed",
        detail: `${row.name}'s preview origin has no address this hub can name.`,
      });
    }
    const browsed: Browsed = {
      url: previewEnterUrl(origin, entry.ticket, path),
      expiresAt: new Date(entry.expiresAt).toISOString(),
      ...(directions
        ? {
            directions: directions.map((one) => ({
              name: one.name,
              url: `${origin}${one.path}`,
            })),
          }
        : {}),
    };
    return browsed;
  };

  /**
   * Preview, page or design folder `row` drawn as the person's panel draws it, for session
   * `instance`'s `artifact_read` with `png`: the hub machine's daemon opens
   * it in its Chromium (agent artifact-picture.ts) where `artifact_browse`
   * would, on its own preview origin, here on loopback, so the proxy's
   * overlay and the real origin are in it; a sleeping server is woken by
   * the page's load; at its state's `link` (a query merged into its own, or
   * a hash) when one is named. Its picture, base64 PNG, with how much of it was drawn when the page ran past the limit; refused in words
   * when no daemon runs on the hub's machine (that machine away: the
   * daemon is what connects it) or it didn't draw in time.
   */
  const pictureOf = async (
    instance: InstanceRow,
    row: ArtifactRow,
    {
      link,
      scheme,
      screen,
      width,
    }: {
      link?: string;
      scheme?: "light" | "dark";
      screen?: boolean;
      width: number;
    },
    /** Its asker's: the draw is let go where it runs once it aborts. */
    signal: AbortSignal
  ) => {
    const machineId = await ctx.ownMachineId;
    if (!ctx.registry.agent(machineId)) {
      return awayProblem(
        machineId,
        `${row.name} wasn't drawn: no CawCo daemon runs on the hub's machine to open it unseen. Start one there, then call again.`
      );
    }
    const asked = await drawnHere(
      instance,
      row,
      (url) =>
        ctx.machineCalls.readStoppable(
          machineId,
          ARTIFACT_PICTURE,
          [
            {
              url,
              width,
              ...withoutUndefined({ scheme, screen }),
              artifact: { id: row.id, kind: row.kind, name: row.name },
              sync: `/__cawco/artifact/${row.id}`,
            } satisfies PictureAsk,
          ],
          { caller: "an artifact's picture", signal }
        ),
      link
    );
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    switch (asked.kind) {
      case "unanswered":
        return asked.reason === "dead"
          ? awayProblem(
              machineId,
              `${row.name} wasn't drawn: the hub's machine didn't draw it (its daemon isn't connected).`
            )
          : silentProblem(
              `${row.name} wasn't drawn: the hub's machine didn't draw it within ${secondsOf(asked.after)} s.`
            );
      case "answered":
        break;
      default:
        throw unreachable(asked);
    }
    const told = asked.value.result;
    const png = told?.png;
    if (!asked.value.ok || typeof png !== "string") {
      return problem(502, {
        code: "picture-none",
        detail:
          asked.value.error ??
          `${row.name} wasn't drawn: the hub's machine answered no picture.`,
      });
    }
    return { png, ...(told?.cut ? { cut: told.cut } : {}) };
  };

  /**
   * Each of `elements` looked for on preview or page `row` as the person's
   * panel draws it (`artifact_ask`, core element-asks.ts `ARTIFACT_FIND`):
   * opened by the hub machine's daemon as {@link pictureOf} opens it, at
   * the panel's width. Null when its current page can't answer: no daemon
   * on the hub's machine, the page didn't open, or no answer came.
   */
  const findOn = async (
    instance: InstanceRow,
    row: ArtifactRow,
    elements: AskedElement[],
    signal: AbortSignal
  ): Promise<ElementsFound | null> => {
    const machineId = await ctx.ownMachineId;
    if (!ctx.registry.agent(machineId)) {
      return null;
    }
    const asked = await drawnHere(instance, row, (url) =>
      ctx.machineCalls.readStoppable(
        machineId,
        ARTIFACT_FIND,
        [
          {
            url,
            width: PICTURE_VIEW.width,
            artifact: { id: row.id, kind: row.kind, name: row.name },
            sync: `/__cawco/artifact/${row.id}`,
            elements,
          } satisfies FindAsk,
        ],
        { caller: "an artifact's elements", signal }
      )
    );
    if (
      asked instanceof ElysiaStatus ||
      asked.kind !== "answered" ||
      !asked.value.ok
    ) {
      return null;
    }
    return asked.value.result ?? null;
  };

  /**
   * Picture `png` kept at `path` in session `instance`'s workspace, the
   * boundary its spawns carry ({@link sessionWorkspace}) (`artifact_read`'s
   * `save`), written by the workspace's machine with the
   * writer its inputs land by (agent inputs.ts `savePicture`), which refuses
   * a path outside the clone and the scratch dir in words. The path written.
   */
  const keepPicture = async (
    instance: InstanceRow,
    path: string,
    png: string
  ) => {
    const workspace = ctx.sessionWorkspace(instance);
    if (!workspace) {
      return problem(409, {
        code: "picture-save-no-workspace",
        detail:
          "save keeps a picture in your workspace, and this session runs in none; read it without save.",
      });
    }
    const asked = await ctx.machineCalls.callAgent(
      instance.machineId,
      CONTROL_WORKSPACE_SAVE,
      [workspace, path, png]
    );
    switch (asked.kind) {
      case "unanswered":
        return asked.reason === "dead"
          ? awayProblem(
              instance.machineId,
              `The picture wasn't saved: ${ctx.machineName(instance.machineId)} isn't connected.`
            )
          : silentProblem(
              `The picture wasn't saved: ${ctx.machineName(instance.machineId)} didn't answer within ${secondsOf(asked.after)} s.`
            );
      case "answered":
        break;
      default:
        throw unreachable(asked);
    }
    const saved = asked.value.result;
    if (!(asked.value.ok && saved)) {
      return problem(502, {
        code: "picture-save-failed",
        detail: `The picture wasn't saved: ${asked.value.error ?? "its machine answered nothing"}.`,
      });
    }
    if ("refused" in saved) {
      return problem(400, {
        code: "picture-save-refused",
        detail: saved.refused,
      });
    }
    return saved.path;
  };

  return {
    openDiagramAsCanvas,
    browseAt,
    pictureOf,
    findOn,
    keepPicture,
  };
};
