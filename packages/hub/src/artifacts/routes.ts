/**
 * The artifact routes (Projects spec §5.10), on the session that made the
 * artifact: the panel's list, its Show and Remove, what the six tools call, and the
 * lookup a chip of an artifact opens with. A session reaches only its own
 * artifacts, and those it handed to its parent (update, read);
 * any other id is 404. The person's Send is on the preview
 * listener, beside the doc's socket (page-posts.ts `artifactSend`).
 */

import { PICTURE_LIMITS } from "@cawco/core/artifact-picture";
import { BLOCK_STILL_KEY } from "@cawco/core/block-stills";
import { SHOWN_FAILURES } from "@cawco/core/preview/protocol";
import { VIEWER_MOST } from "@cawco/core/stage";
import type { TuneTold } from "@cawco/core/stage-tune";
import { hubFailureWords } from "@cawco/core/words/hub-failure";
import type { Server } from "bun";
import { Elysia, ElysiaStatus, problem, t, ValidationError } from "elysia";
import type { BlockPicks } from "../block-picks";
import { sessionReadOf } from "../hub-auth";
import {
  askBody,
  citeBody,
  closeQuestionBody,
  commentsFields,
  componentBody,
  createBody,
  pickBody,
  readFields,
  replyBody,
  resolveBody,
  SHAPES,
  settleBody,
  sheetBody,
  statementsBody,
  titleBody,
  tuneToldBody,
  updateBody,
} from "./bodies";
import {
  createArtifact,
  readAsked,
  sheetChangeOf,
  updateArtifact,
  updateComponent,
} from "./calls";
import { type Artifacts, THUMBNAIL_BYTES } from "./service";
import { PNG_SIGNATURE } from "./sync";

/** A thumbnail's scheme as the pane sends it: base64 PNG, or null where none was drawn. */
const thumbnailPng = t.Nullable(
  t.String({ maxLength: Math.ceil(THUMBNAIL_BYTES / 3) * 4 })
);

/** A base64 PNG's bytes; refused when it is not a PNG. */
const pngOf = (base64: string | null) => {
  if (base64 === null) {
    return null;
  }
  const bytes = Uint8Array.from(Buffer.from(base64, "base64"));
  if (!PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) {
    return problem(422, {
      code: "artifact-thumbnail-not-png",
      detail: "A thumbnail is a PNG.",
    });
  }
  return bytes;
};

/**
 * The idle timer lifted off a call that waits on a machine (index.ts
 * `idleTimeout`): a stage cloned and started, a canvas drawn, a move
 * measured say nothing on the request until they answer, and a cold,
 * loaded machine takes longer over them than the timer allows. What ends
 * such a call is the machine's own word: it is waited on while the
 * machine's beats name it and let go a quiet spell after the last that did
 * (machine-calls.ts `answeredWhileNamed`, core bounded.ts `QUIET_MS`), and
 * the daemon lets a page go that shows no life as long (agent
 * stage-render.ts `pageLive`). A read is let go too once its asker is gone.
 */
const waitsOnMachine = ({
  request,
  server,
}: {
  request: Request;
  server: Pick<Server<unknown>, "timeout"> | null;
}): void => {
  server?.timeout(request, 0);
};

/** Who moves the panel: `by=agent` from the session's own tools; left out, the person. */
const handQuery = t.Object({ by: t.Optional(t.Literal("agent")) });

export const artifactRoutes = (artifacts: Artifacts, blockPicks: BlockPicks) =>
  new Elysia()
    // A request the validator refused, never in the validator's own text. A
    // session's own reads are told what their tool takes; every other route
    // is the person's (a session's tools call calls.ts, never HTTP), and a
    // screen shows them what comes back, so it is the product's words.
    .onError(({ error, request }) => {
      const { pathname: path } = new URL(request.url);
      if (!(error instanceof ValidationError && path.includes("/artifacts"))) {
        return;
      }
      // Files' own reads: the validator's word is enough there.
      if (path.endsWith("/search") || path.includes("/thumbnail")) {
        return problem(422, {
          code: "files-asked-shape-hub",
          detail: "Files asked in a shape the hub doesn't take.",
        });
      }
      let detail = `${hubFailureWords.unreadRequest}.`;
      if (path.endsWith("/design-map")) {
        detail = SHAPES.map;
      } else if (sessionReadOf(request.method, path) !== null) {
        detail = SHAPES.read;
      }
      return problem(422, { code: "artifact-shape", detail });
    })
    // Every artifact the session holds: its panel's menu.
    .get("/api/instances/:id/artifacts", ({ params }) =>
      artifacts.list(params.id)
    )
    // The conversation's artifacts, as its replies name them, and which of
    // them its Library lists. The dashboard's alone, so out of the app's API
    // document.
    .get(
      "/api/instances/:id/artifacts/conversation",
      { detail: { hide: true } },
      ({ params }) => artifacts.conversation(params.id)
    )
    // What the session's tree asked the person, open or answered and not
    // yet taken (core session-questions.ts): its own screen's list. The
    // dashboard's alone, so out of the app's API document.
    .get(
      "/api/instances/:id/questions",
      { detail: { hide: true } },
      ({ params }) => artifacts.sessionQuestions(params.id)
    )
    // What the session put to the person outside a tool call and waits on
    // (core parked.ts): its design graphs' picks between directions and its
    // decision cards the person decides, which its composer parks. `every`:
    // its enlarged picks too, for the composer of the conversation above
    // it, which parks every pick of its delegates (tsk-521).
    .get("/api/instances/:id/parked", ({ params, query }) =>
      artifacts.parked(params.id, query.every === "1")
    )
    // The Picks its replies' blocks asked as its questions, whatever their
    // state (core inline-blocks.ts `BlockPicksRead`): each block draws its
    // Pick's answer from it. The dashboard's alone, so out of the app's API
    // document.
    .get(
      "/api/instances/:id/block-picks",
      { detail: { hide: true } },
      ({ params }) => blockPicks.read(params.id)
    )
    // Files' search: the session's artifacts a query matches by name or by
    // the words on their page, best first, with the words round a hit.
    .get(
      "/api/instances/:id/artifacts/search",
      { query: t.Object({ q: t.String() }) },
      ({ params, query }) => artifacts.search(params.id, query.q)
    )
    // A screen's thumbnail of a page or preview, kept as its latest picture.
    .put(
      "/api/instances/:id/artifacts/:artifact/thumbnail",
      {
        body: t.Object({
          light: thumbnailPng,
          dark: thumbnailPng,
          single: t.Boolean(),
        }),
      },
      ({ params, body }) => {
        const light = pngOf(body.light);
        if (light instanceof ElysiaStatus) {
          return light;
        }
        const dark = pngOf(body.dark);
        if (dark instanceof ElysiaStatus) {
          return dark;
        }
        return artifacts.keepThumbnail(params.id, params.artifact, {
          light,
          dark,
          single: body.single,
        });
      }
    )
    // The state a design graph's Compare stands beside the live drawing: the stage's own render of it, and its parts.
    .get(
      "/api/instances/:id/artifacts/:artifact/compared",
      {
        query: t.Object({
          story: t.String({ minLength: 1 }),
          scheme: t.Union([t.Literal("light"), t.Literal("dark")]),
          width: t.Numeric({ minimum: 1 }),
          direction: t.Optional(t.String({ minLength: 1 })),
        }),
      },
      ({ params, query, request, server }) => {
        waitsOnMachine({ request, server });
        return artifacts.comparedStill(
          params.id,
          params.artifact,
          {
            story: query.story,
            scheme: query.scheme,
            ...(query.direction ? { direction: query.direction } : {}),
            width: Math.round(query.width),
          },
          request.signal
        );
      }
    )
    // Files' page with no thumbnail: drawn on the hub in both schemes, and kept.
    .post(
      "/api/instances/:id/artifacts/:artifact/thumbnail/draw",
      ({ params, request, server }) => {
        waitsOnMachine({ request, server });
        return artifacts.drawThumbnail(params.id, params.artifact);
      }
    )
    // A page of every artifact the session acts on, with whose move each is (artifact_list).
    .get(
      "/api/instances/:id/artifacts/list",
      {
        query: t.Object({
          cursor: t.Optional(t.String()),
          waiting: t.Optional(t.BooleanString()),
        }),
      },
      ({ params, query }) =>
        artifacts.status(params.id, {
          cursor: query.cursor,
          waitingOnly: query.waiting === true,
        })
    )
    .post(
      "/api/instances/:id/artifacts",
      { body: createBody },
      ({ params, body, request, server }) => {
        waitsOnMachine({ request, server });
        return createArtifact(artifacts, params.id, body);
      }
    )
    .get(
      "/api/instances/:id/artifacts/:artifact",
      {
        query: t.Object({
          since: t.Optional(t.Numeric({ minimum: 0 })),
          png: t.Optional(t.BooleanString()),
          // A preview's or a page's picture: its width in CSS px.
          width: t.Optional(
            t.Numeric({
              minimum: PICTURE_LIMITS.minWidth,
              maximum: PICTURE_LIMITS.maxWidth,
              multipleOf: 1,
            })
          ),
          detail: t.Optional(
            t.Union([t.Literal("summary"), t.Literal("story")])
          ),
          ...readFields.properties,
          render: t.Optional(t.BooleanString()),
          layout: t.Optional(t.BooleanString()),
          // JSON: core stage-measure.ts `MeasureAsk`, one move to measure on state.story.
          measure: t.Optional(t.String()),
          verify: t.Optional(t.BooleanString()),
        }),
      },
      ({ params, query, request, server }) => {
        waitsOnMachine({ request, server });
        return readAsked(
          artifacts,
          params.id,
          params.artifact,
          query,
          request.signal
        );
      }
    )
    .patch(
      "/api/instances/:id/artifacts/:artifact",
      { body: updateBody },
      ({ params, body, request, server }) => {
        waitsOnMachine({ request, server });
        return updateArtifact(artifacts, params.id, params.artifact, body);
      }
    )
    // A design graph's change by its session (artifact_update): a states file's story args or op, or the canvas's own edges, groups or dials.
    .patch(
      "/api/instances/:id/artifacts/:artifact/component",
      // The agent's tool alone calls it: no dashboard or app reads its answer.
      { body: componentBody, detail: { hide: true } },
      ({ params, body, request, server }) => {
        waitsOnMachine({ request, server });
        return updateComponent(artifacts, params.id, params.artifact, body);
      }
    )
    // Any kind's head line (artifact_update's ask): checked as a create's is, then every open view's head morphs to it.
    .post(
      "/api/instances/:id/artifacts/:artifact/ask",
      { body: askBody, detail: { hide: true } },
      ({ params, body }) =>
        artifacts.askUpdate(params.id, params.artifact, body.ask)
    )
    // Any kind's title (artifact_update's title): checked as a create's is, then every surface that names it says it.
    .post(
      "/api/instances/:id/artifacts/:artifact/title",
      { body: titleBody, detail: { hide: true } },
      ({ params, body }) =>
        artifacts.titleUpdate(params.id, params.artifact, body.title)
    )
    // Where a design graph's or a decision page's pick is made (artifact_update's pick): the composer's list reads it again.
    .post(
      "/api/instances/:id/artifacts/:artifact/pick",
      { body: pickBody, detail: { hide: true } },
      ({ params, body }) =>
        artifacts.pickUpdate(params.id, params.artifact, body.pick)
    )
    // A card settled for the person (settle, Decision rules): written as the person's pick is, with who settled it.
    .post(
      "/api/instances/:id/artifacts/:artifact/settle",
      { body: settleBody },
      async ({ params, body }) =>
        await artifacts.settle(params.id, params.artifact, body)
    )
    // A pick recorded from the person's own words (record_pick): his pin or message, quoted, checked by the hub.
    .post(
      "/api/instances/:id/artifacts/:artifact/cite",
      { body: citeBody },
      ({ params, body }) => artifacts.cite(params.id, params.artifact, body)
    )
    // question_close: the session takes a question from the person's answer, or withdraws it; nothing is deleted.
    .post(
      "/api/instances/:id/artifacts/questions/close",
      { body: closeQuestionBody },
      ({ params, body }) => artifacts.closeQuestion(params.id, body)
    )
    // A decision page's revision (artifact_update's statements): merged into its program by name; what changed.
    .post(
      "/api/instances/:id/artifacts/:artifact/statements",
      { body: statementsBody },
      async ({ params, body }) =>
        await artifacts.revise(params.id, params.artifact, body.statements)
    )
    // The person's Save in a sheet's inspector, or its story buttons: written by the stage, told to the session.
    .post(
      "/api/instances/:id/artifacts/:artifact/sheet",
      { body: sheetBody },
      async ({ params, body, request, server }) => {
        waitsOnMachine({ request, server });
        const change = sheetChangeOf(body);
        return change instanceof ElysiaStatus
          ? change
          : await artifacts.sheetWrite(params.id, params.artifact, change);
      }
    )
    // The panel's word on Tune for the session: a kept change that didn't take, or the person's Ask the agent.
    .post(
      "/api/instances/:id/artifacts/:artifact/tune-told",
      { body: tuneToldBody },
      ({ params, body }) =>
        artifacts.tuneTold(params.id, params.artifact, body.told as TuneTold[])
    )
    // The panel's Verify: a design system round on a design graph, its verdict to the canvas's session.
    .post(
      "/api/instances/:id/artifacts/:artifact/verify",
      async ({ params, request, server }) => {
        waitsOnMachine({ request, server });
        return {
          verify: await artifacts.verifyFor(params.id, params.artifact),
        };
      }
    )
    // The library of the session's workspace: its components, paged, or one's
    // card (design_map). An agent's alone, so out of the app's API document.
    .get(
      "/api/instances/:id/artifacts/design-map",
      {
        detail: { hide: true },
        query: t.Object({
          dir: t.Optional(t.String({ minLength: 1 })),
          at: t.Optional(t.String({ minLength: 1 })),
          query: t.Optional(t.String({ minLength: 1 })),
          component: t.Optional(t.String({ minLength: 1 })),
          limit: t.Optional(t.Numeric({ minimum: 1 })),
          cursor: t.Optional(t.String()),
          response_format: t.Optional(
            t.Union([t.Literal("concise"), t.Literal("detailed")])
          ),
        }),
      },
      async ({ params, query, request, server }) => {
        waitsOnMachine({ request, server });
        return await artifacts.designMap(
          params.id,
          {
            ...(query.dir ? { dir: query.dir } : {}),
            ...(query.query ? { query: query.query } : {}),
            ...(query.component ? { component: query.component } : {}),
            ...(query.limit ? { limit: query.limit } : {}),
            ...(query.cursor ? { cursor: query.cursor } : {}),
            ...(query.response_format === "detailed" ? { detailed: true } : {}),
          },
          query.at
        );
      }
    )
    // Removes the artifact (the panel's Remove; artifact_delete with by=agent).
    // The panel that showed it shows the next newest after the person's
    // Remove, and closes after the agent's.
    .delete(
      "/api/instances/:id/artifacts/:artifact",
      { query: handQuery },
      async ({ params, query }) =>
        await artifacts.remove(params.id, params.artifact, query.by ?? "person")
    )
    // The person's pins on the session's artifacts, with their threads (comment_read).
    .get(
      "/api/instances/:id/artifacts/comments",
      {
        query: t.Object({
          ...commentsFields,
          // The session itself reads them (its comment_read tool): what it reads counts as heard.
          reader: t.Optional(t.Literal("session")),
        }),
      },
      ({ params, query }) =>
        artifacts.commentRead(params.id, {
          artifact: query.artifact,
          filter: query.filter ?? "open",
          since: query.since,
          bySession: query.reader === "session",
        })
    )
    // The agent answers a pin in its thread (comment_reply).
    .post(
      "/api/instances/:id/artifacts/comments/:pin/reply",
      { body: replyBody },
      ({ params, body }) => artifacts.commentReply(params.id, params.pin, body)
    )
    // The agent resolves a pin (comment_resolve).
    .post(
      "/api/instances/:id/artifacts/comments/:pin/resolve",
      { body: resolveBody },
      ({ params, body }) =>
        artifacts.commentResolve(params.id, params.pin, body.text)
    )
    // Whether a view has it on screen within 10 s, or why not; 503 when its
    // server could not start. The person's show unless by=agent (artifact_show).
    // The answer's href is where the person goes instead: a project's setup
    // page's landing, or, for the person's show of one this session's panel
    // does not hold, the session that holds it.
    .post(
      "/api/instances/:id/artifacts/:artifact/show",
      {
        query: handQuery,
        // The place the person's press opens it at (core `ArtifactPlace`): a
        // pin, a decision card, a changed spot. A project's setup page lands
        // at the card (core `setupLanding`); one another session holds opens
        // there at the place (core `artifactStopHref`).
        body: t.Optional(
          t.Object({
            at: t.Optional(
              t.Union([
                t.Object({ pin: t.Integer({ minimum: 1 }) }),
                t.Object({ card: t.String({ minLength: 1 }) }),
                t.Object({
                  change: t.String({ minLength: 1 }),
                }),
              ])
            ),
          })
        ),
      },
      async ({ params, query, body, request, server }) => {
        waitsOnMachine({ request, server });
        return await artifacts.show(
          params.id,
          params.artifact,
          query.by ?? "person",
          body?.at ?? { top: true }
        );
      }
    )
    // Where the session's own browser opens the artifact (artifact_browse):
    // a one-time address, and when it stops opening. The tool alone calls it.
    .post(
      "/api/instances/:id/artifacts/:artifact/browse",
      { detail: { hide: true } },
      async ({ params }) => await artifacts.browse(params.id, params.artifact)
    )
    // Whether the person's show of it opens in this session's panel: what a
    // chip's press draws the panel by before the show has answered. The
    // dashboard's alone, so out of the app's API document.
    .get(
      "/api/instances/:id/artifacts/:artifact/opens",
      { detail: { hide: true } },
      ({ params }) => artifacts.opensHere(params.id, params.artifact)
    )
    // A view (a dashboard tab, the app) has the artifact on screen at the
    // open frame's revision, or could not load it: the waiting show answers.
    // `taking`: its frame takes the page in still, and the show waits on.
    .post(
      "/api/instances/:id/artifacts/:artifact/shown",
      {
        body: t.Union([
          t.Object({
            client: t.String({ minLength: 1 }),
            revision: t.String({ minLength: 1 }),
            taking: t.Literal(true),
          }),
          t.Object({
            client: t.String({ minLength: 1 }),
            revision: t.String({ minLength: 1 }),
            ok: t.Boolean(),
            error: t.Optional(t.UnionEnum(SHOWN_FAILURES)),
          }),
        ]),
      },
      ({ params, body }) =>
        "taking" in body
          ? artifacts.taking(params.id, params.artifact, body)
          : artifacts.shown(params.id, params.artifact, body)
    )
    // A design graph as a reply's block draws it, from its build: the media a
    // decision page's Preview reads (core `DecisionMedia`, its address the
    // block's own), its build made current behind the answer, so the
    // block's next look finds an edit built.
    .get("/api/instances/:id/artifacts/:artifact/drawing", ({ params }) =>
      artifacts.drawingOf(params.id, params.artifact)
    )
    // What a decision page's pieces show now, for the composer its cards park
    // in: the media its own Previews and Canvases read (core
    // `DecisionMedia`). The dashboard's alone, so out of the app's API
    // document.
    .get(
      "/api/instances/:id/artifacts/:artifact/card-media",
      { detail: { hide: true } },
      ({ params }) => artifacts.cardMedia(params.id, params.artifact)
    )
    // The person is on something that opens it: a design graph's sleeping
    // stage starts waking before the press lands. The dashboard's alone, so
    // out of the app's API document.
    .post(
      "/api/artifacts/:artifact/wake",
      { detail: { hide: true } },
      ({ params }) => artifacts.wakeAhead(params.artifact)
    )
    // A picture an option of a decision page shows, for the same composer
    // (option-shows.ts). Served on the dashboard's own origin: shown, never
    // run (no script, no frame), as a project folder's file is.
    .get(
      "/api/artifacts/:artifact/pictures/:name",
      { detail: { hide: true } },
      ({ params, set }) => {
        const file = artifacts.cardPicture(params.artifact, params.name);
        if (file instanceof ElysiaStatus) {
          return file;
        }
        set.headers["content-security-policy"] = "sandbox; default-src 'none'";
        set.headers["x-content-type-options"] = "nosniff";
        // A revision writes the next picture at the same address.
        set.headers["cache-control"] = "private, no-cache";
        return Bun.file(file);
      }
    )
    // The shape a reply's block heard its design say at rest, kept for the
    // next Preview of the same stories, width and args like it.
    .post(
      "/api/instances/:id/artifacts/:artifact/drawing/shape",
      {
        body: t.Object({
          args: t.Optional(t.Record(t.String(), t.Unknown())),
          built: t.String(),
          by: t.String({ maxLength: VIEWER_MOST, minLength: 1 }),
          h: t.Number(),
          stories: t.Array(t.String({ maxLength: 512 }), { maxItems: 64 }),
          w: t.Nullable(t.Number()),
          width: t.Nullable(t.Number({ exclusiveMinimum: 0 })),
        }),
      },
      ({ params, body }) =>
        artifacts.drawnShape(params.id, params.artifact, body)
    )
    // The artifact's doc as a person's view reads it (the app's panel): its
    // picks and their send. No read of the session's, and it never wakes a stage.
    .get("/api/instances/:id/artifacts/:artifact/view", ({ params }) =>
      artifacts.viewOf(params.id, params.artifact)
    )
    // The artifact into its project's folder at artifacts/<name>/, one commit (artifact_promote).
    .post(
      "/api/instances/:id/artifacts/:artifact/promote",
      async ({ params }) => await artifacts.promote(params.id, params.artifact)
    )
    // A draft canvas went out with the composer's send: no longer a draft.
    .post("/api/instances/:id/artifacts/:artifact/sent", ({ params }) =>
      artifacts.sent(params.id, params.artifact)
    )
    // An artifact by id, with the session that made it: what a chip of it opens on (dashboard artifact-names.svelte.ts).
    .get("/api/artifacts/:artifact", ({ params }) =>
      artifacts.find(params.artifact)
    )
    // What its program links to: the `cawco:` references its words name and
    // the artifacts its pieces show, all a dashboard framing it says faces
    // of to the page and opens for it (core reference-faces.ts).
    .get("/api/artifacts/:artifact/links", ({ params }) =>
      artifacts.links(params.artifact)
    )
    // An artifact's latest picture in a scheme (Files' cards). The list names
    // it with its `at`, so a new one is a new address and this one never
    // changes under it.
    .get(
      "/api/artifacts/:artifact/thumbnail/:scheme",
      {
        params: t.Object({
          artifact: t.String(),
          scheme: t.Union([t.Literal("light"), t.Literal("dark")]),
        }),
        // When the picture was drawn, which names the address so a browser
        // reads a new one afresh (dashboard artifact-api.ts `thumbnailUrl`);
        // the file served is the latest either way.
        query: t.Object({ at: t.Optional(t.String()) }),
      },
      ({ params, set }) => {
        const png = artifacts.thumbnailFile(params.artifact, params.scheme);
        if (png instanceof ElysiaStatus) {
          return png;
        }
        if (!png) {
          return problem(404, {
            code: "no-picture-yet",
            detail: "No picture yet.",
          });
        }
        set.headers["content-type"] = "image/png";
        set.headers["cache-control"] = "private, max-age=31536000, immutable";
        return new Blob([new Uint8Array(png)]);
      }
    )
    // A design's still for one drawing of a reply's block version (core
    // block-stills.ts): what the stage drew of it as that version was
    // written, which the block stands as once a newer version replaces it.
    // Its key names the version, so the picture under it never changes.
    .get(
      "/api/artifacts/:artifact/stills/:key",
      {
        params: t.Object({
          artifact: t.String(),
          key: t.String({ pattern: BLOCK_STILL_KEY.source }),
        }),
        query: t.Object({
          scheme: t.Union([t.Literal("light"), t.Literal("dark")]),
        }),
      },
      ({ params, query, set }) => {
        const png = artifacts.stillFile(
          params.artifact,
          params.key,
          query.scheme
        );
        if (png instanceof ElysiaStatus) {
          return png;
        }
        if (!png) {
          return problem(404, {
            code: "no-still-kept",
            detail: "No still was kept of this version.",
          });
        }
        set.headers["content-type"] = "image/png";
        set.headers["cache-control"] = "private, max-age=31536000, immutable";
        return new Blob([new Uint8Array(png)]);
      }
    )
    // A canvas as a send carries it: the .excalidraw file, the outline, the picture.
    .get("/api/artifacts/:artifact/export", ({ params }) =>
      artifacts.export(params.artifact)
    );
