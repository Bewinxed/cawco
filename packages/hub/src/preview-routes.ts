/**
 * The hub's routes for previews, on its own origin (the dashboard's, through
 * its `/api` and `/ws` relays): the fleet's preview mode (Settings ›
 * Previews, Caw's `admin_previews_*`), a session's preview origin (a canvas
 * asks it before it loads), and what the person's pane does with an
 * artifact's document. The pane is on the dashboard's origin and the page on
 * the preview's, so the pane joins the doc and sends here, never on the
 * preview origin.
 */

import type { PreviewNames } from "@cawco/core/browser";
import { dashboardOriginOf } from "@cawco/core/browser-gate";
import {
  SEND_CONTROL_NAMES,
  SEND_WRITES_MAX,
} from "@cawco/core/comments/model";
import { PAIRING_REQUIRED } from "@cawco/core/hub-auth";
import type { ArtifactAddress } from "@cawco/core/preview/routes";
import { Elysia, problem, t } from "elysia";
import type { Static } from "typebox";
import { AGENT_REFUSES } from "./artifacts/gate";
import type { Browsed } from "./artifacts/shapes";
import type { ArtifactSocketEnd } from "./artifacts/sync";
import { roundOf, type WriteKeyring } from "./artifacts/write-key";
import type { PreviewPassesDb } from "./db/preview-passes";
import { projectOrigin } from "./db/previews";
import { hidden } from "./hidden";
import type { BrowserPassHolder, Caller, HubAuthShape } from "./hub-auth";
import { noteParent, type PreviewListeners } from "./preview";
import {
  type Asker,
  holdsPass,
  mintLoadMark,
  mintTicket,
  presentedPasses,
} from "./preview-access";
import type { PreviewOriginDeps } from "./preview-control";
import { type AnyProblem, isProblem } from "./refusal";
import type { UnsentOrigins } from "./unsent-origins";

/** A panel asked for an artifact its session doesn't see. */
const NO_SUCH_ARTIFACT = "This session has no such artifact.";

export const previewSettingsBody = t.Object({
  mode: t.Union([t.Literal("port"), t.Literal("host")]),
  // A host name's 253, its scheme and a port.
  pattern: t.Optional(t.String()),
});

/**
 * How every session's previews are reached, fleet-wide: the routes answer it,
 * and the admin tools read and change it directly. A change stops every
 * listener, a refused one too: each shown preview opens again where the mode
 * now standing serves it (`republish`).
 */
export const previewSettings = (deps: {
  listeners: PreviewListeners;
  /** Every shown preview again, at its address now: the mode changed. */
  republish: () => void;
}) => ({
  get: () => deps.listeners.settings(),
  set: async (body: Static<typeof previewSettingsBody>) => {
    try {
      return await deps.listeners.set(body);
    } finally {
      // Every listener stopped for the change, a refused one too: each
      // shown preview opens again where the mode now standing serves it.
      deps.republish();
    }
  },
});

export const previewRoutes = (deps: {
  /** A socket's caller at its open, or a request's by its headers (hub-auth.ts `classify`): an agent's browser's doc link writes no pick. */
  callerOfSocket: (headers: Record<string, string | undefined>) => Caller;
  /** Who asks, for a ticket or a load of theirs: the paired device a request comes from and the page key it showed (hub-auth.ts), each null on a trusted hub, which pairs none. */
  askerOf: (request: Request) => Asker;
  /** The person's socket held by their device and page key, whose end closes it (hub-auth.ts). */
  holdSocket: HubAuthShape["holdSocket"];
  releaseSocket: HubAuthShape["releaseSocket"];
  /** Whether the hub knows session `id`. */
  hasInstance: (id: string) => boolean;
  /** Whether the hub keeps project `id`. */
  hasProject: (id: string) => boolean;
  /**
   * The origin artifact `id`'s newest version is served on (a next version
   * held for its owner's panel included), its listener started when it has
   * none: an HTML page or a folder preview one of this load's own (db
   * previews.ts `loadOrigin`), a machine's preview or sheet its own,
   * anything else its session's or its project's. Undefined when no session
   * or project holds it; the listeners' refusal when its origin does not
   * open. `key` names that origin.
   */
  artifactAddress: (
    id: string
  ) => Promise<
    { address: ArtifactAddress; key: string } | AnyProblem | undefined
  >;
  /**
   * Where browser `holder`, an agent's, opens artifact `id` itself: what
   * `artifact_browse` answers a session that drives it (server.ts), or why
   * none of them may.
   */
  agentsPage: (
    id: string,
    holder: BrowserPassHolder
  ) => Promise<Browsed | AnyProblem>;
  /** Whether session `instanceId`'s panel may hold artifact `artifactId`: its own, one it made, or its delegation tree's (artifacts/service.ts `panelSees`). */
  panelSees: (instanceId: string, artifactId: string) => boolean;
  listener: Pick<PreviewOriginDeps, "kindOf" | "ownerOf" | "send" | "socket">;
  listeners: PreviewListeners;
  /** The page keys that the writes of the browser that asks are sealed on (hub-auth.ts). */
  keyringOf: (request: Request) => WriteKeyring;
  passes: PreviewPassesDb;
  /** What a page the person has open holds that the hub doesn't (core `SendBody.writes`), applied to artifact `id`'s doc: why not, or null (artifacts/sync.ts `takeSentWrites`). */
  takeWrites: (
    id: string,
    writes: string,
    keyring: WriteKeyring
  ) => string | null;
  /** Port mode's names: the host the hub's links name, which every session's port stands on; null for an IP. */
  portNames: () => PreviewNames["names"];
  /** Every shown preview again, at its address now: the mode changed. */
  republish: () => void;
  /** The origins whose pages kept the person's words before the update core unsent-words.ts names. */
  unsentOrigins: UnsentOrigins;
}) => {
  /** Each pane's doc socket, as the artifact sync code keeps one. */
  const panes = new Map<string, ArtifactSocketEnd>();
  const settings = previewSettings(deps);
  /** The dashboard that asks where a page is served is the one that frames it, which a hub just started may not have heard from yet; an agent's browser is no dashboard of the person's. */
  const framer = (headers: Record<string, string | undefined>): void => {
    if (deps.callerOfSocket(headers).kind !== "browser") {
      noteParent(dashboardOriginOf(headers));
    }
  };
  return (
    new Elysia()
      .get("/api/preview-settings", () => settings.get())
      .put("/api/preview-settings", { body: previewSettingsBody }, ({ body }) =>
        settings.set(body)
      )
      // Whether the hub reaches a preview origin itself now, which this
      // browser didn't (core preview-reach.ts): the pane says which side
      // fails.
      .get(
        "/api/preview-reach",
        { query: t.Object({ origin: t.String() }) },
        ({ query }) => deps.listeners.reach(query.origin)
      )
      // A session's preview origin, its listener started when it has none.
      .post("/api/instances/:id/preview-address", ({ headers, params }) => {
        if (!deps.hasInstance(params.id)) {
          return problem(404, {
            code: "no-such-session",
            detail: "No such session.",
          });
        }
        framer(headers);
        return deps.listeners.ready(params.id);
      })
      // The names a session's browser opens previews on (artifact_browse),
      // for its machine's browser container to resolve (agent
      // container-host.ts): host mode's domain, else the host the hub's
      // links name, which port mode's origins stand on.
      .get("/api/preview-names", hidden, (): PreviewNames => ({
        names: deps.listeners.names() ?? deps.portNames(),
      }))
      // A ticket into the previews, a host-mode name or an origin's own port
      // (preview-access.ts), bound to the device that asks: the dashboard
      // spends it once per browser and host, the app once per web view's
      // load. Only a client this API already trusts gets one (core
      // browser-gate.ts refuses a page of any other origin, a preview's above
      // all).
      .post("/api/preview-ticket", ({ request }) =>
        mintTicket(deps.askerOf(request))
      )
      // The person's own sign-out of previews: every pass of the device that
      // asks, or (a trusted hub's browser, which has no device) the pass its
      // relay presents. Every frame of theirs is locked at its next request.
      // No screen calls it yet, so the apps' document leaves it out.
      .delete("/api/preview-pass", hidden, ({ request }) => {
        const { deviceId } = deps.askerOf(request);
        let revoked = deviceId ? deps.passes.revoke({ deviceId }) : 0;
        for (const tokenHash of presentedPasses(request)) {
          revoked += deps.passes.revoke({ tokenHash });
        }
        return { revoked };
      })
      // The origin an artifact is served on (a machine's preview its own,
      // whatever its session's panel shows), its listener started when it
      // has none, or the refusal (every preview port in use). The
      // dashboard asks it for each frame it loads of a page or a preview
      // (PreviewPane `hubSaid`, page-source.ts), an HTML page's and a
      // folder's on an origin of that load's own; the app doesn't, so the
      // apps' document leaves it out. `alone`: it stands the frame where no
      // other window reaches it (core page-writes.ts), which its mark says,
      // a trusted hub's too: a page of another origin neither asks this nor
      // reads the answer.
      .post(
        "/api/artifacts/:artifact/preview-address",
        {
          ...hidden,
          body: t.Optional(t.Object({ alone: t.Optional(t.Boolean()) })),
        },
        async ({ body, headers, params, request }) => {
          framer(headers);
          const found = await deps.artifactAddress(params.artifact);
          if (found === undefined) {
            return problem(404, {
              code: "no-session-project-holds",
              detail: "No session or project holds that artifact.",
            });
          }
          if (isProblem(found)) {
            return found;
          }
          const { address, key } = found;
          const asker = deps.askerOf(request);
          const alone = body?.alone === true;
          // A browser with no pass takes it with the address: turned away first, it asked four more times before its page.
          const enter =
            alone && !holdsPass(request, deps.passes, asker.deviceId)
              ? { enter: mintTicket(asker).ticket }
              : {};
          return asker.page === null && !alone
            ? address
            : {
                ...address,
                ...enter,
                mark: mintLoadMark(asker, {
                  alone,
                  artifact: params.artifact,
                  origin: key,
                }),
              };
        }
      )
      // The page of an artifact's link (dashboard routes/artifact/[id]) for
      // whoever follows it: an agent's browser, known by the pass its
      // machine's door puts on its requests (browser-passes.ts), reads the
      // page itself, by the address `artifact_browse` gives; `url` null for
      // the person, whom the link takes to the artifact's own tab.
      .get(
        "/api/artifacts/:artifact/followed",
        hidden,
        async ({ headers, params }) => {
          const caller = deps.callerOfSocket(headers);
          if (caller.kind !== "browser" || caller.pass === null) {
            return { url: null };
          }
          const page = await deps.agentsPage(params.artifact, caller.pass);
          return isProblem(page) ? page : { url: page.url };
        }
      )
      // The way back of a paired browser's tab sent round by its dashboard
      // (preview-server/serve.ts `sentRound`, dashboard routes/artifact/[id]):
      // the address `to` names, signed, and a ticket that enters its origin,
      // bound to the device that asks and the page key it showed, which marks
      // the load the person's (preview-access.ts). The app has no such tab,
      // so the apps' document leaves it out.
      .post(
        "/api/preview-round",
        { ...hidden, body: t.Object({ to: t.String() }) },
        ({ body, request }) => {
          const back = roundOf(body.to);
          return back
            ? {
                address: back.address,
                ticket: mintTicket(deps.askerOf(request)).ticket,
              }
            : problem(410, {
                code: "tab-round-lapsed",
                detail: "This address leads nowhere now.",
              });
        }
      )
      // The one-time move of what pages kept unsent (core unsent-words.ts):
      // the origins to read, and which artifacts' words one may hold.
      .get("/api/unsent-origins", hidden, ({ headers }) => {
        framer(headers);
        return deps.unsentOrigins.standing(deps.listeners.bound);
      })
      .post(
        "/api/unsent-origins/:port/held",
        {
          ...hidden,
          body: t.Object({
            artifacts: t.Array(t.Object({ count: t.Number(), id: t.String() })),
          }),
          params: t.Object({ port: t.Numeric() }),
        },
        ({ body, params }) =>
          deps.unsentOrigins.held(params.port, body.artifacts)
      )
      // A project's preview origin, where its pages are served (Projects spec
      // §5.8): one for the project's life, its listener started when it has none.
      .post("/api/projects/:id/preview-address", ({ headers, params }) => {
        if (!deps.hasProject(params.id)) {
          return problem(404, {
            code: "no-such-project",
            detail: "No such project.",
          });
        }
        framer(headers);
        return deps.listeners.ready(projectOrigin(params.id));
      })
      // The dashboard's Send of a page's picks (the panel head's, a Needs you
      // row's: `control` names it) from any panel that holds it, sent as the
      // page's own send would: to the session that holds the page. Its body
      // is core `SendBody`'s fields, so one it doesn't take is refused (422)
      // as on every route; the page's own send's checks then read it as
      // they read a page's (artifacts/page-posts.ts `artifactSend`).
      .post(
        "/api/instances/:id/artifacts/:artifact/send",
        {
          body: t.Object({
            again: t.Optional(t.Array(t.String())),
            control: t.Optional(t.UnionEnum(SEND_CONTROL_NAMES)),
            pins: t.Optional(t.Array(t.String())),
            text: t.Optional(t.String()),
            writes: t.Optional(t.String()),
          }),
        },
        ({ params, body, request }) => {
          const owner = deps.listener.ownerOf(params.artifact);
          return owner && deps.panelSees(params.id, params.artifact)
            ? deps.listener.send(
                owner,
                params.artifact,
                JSON.stringify(body),
                `POST ${new URL(request.url).pathname}`,
                deps.keyringOf(request)
              )
            : problem(404, {
                code: "no-such-artifact",
                detail: NO_SUCH_ARTIFACT,
              });
        }
      )
      // What a page in a frame of the dashboard's shows that the hub never
      // had, its origin gone from under it (dashboard page-link.svelte.ts
      // `#leaveGone`): sealed by the page's worker as a Send's is, and kept
      // as its socket's would be. It sends nothing to the session, and names
      // none: a decision page stands in the Decisions tab without one.
      .post(
        "/api/artifacts/:artifact/writes",
        {
          ...hidden,
          body: t.Object({ writes: t.String({ maxLength: SEND_WRITES_MAX }) }),
        },
        ({ params, body, request }) => {
          if (deps.listener.kindOf(params.artifact) === undefined) {
            return problem(404, {
              code: "no-such-artifact",
              detail: NO_SUCH_ARTIFACT,
            });
          }
          const refused = deps.takeWrites(
            params.artifact,
            body.writes,
            deps.keyringOf(request)
          );
          return refused
            ? problem(422, { code: "page-writes-refused", detail: refused })
            : { kept: true as const };
        }
      )
      // The pane's link to the artifact's document (artifact-doc.ts).
      .ws("/ws/artifact/:instance/:artifact", {
        open(ws) {
          const { instance, artifact } = ws.params;
          const caller = deps.callerOfSocket(ws.headers);
          if (!(caller.kind === "owner" || caller.kind === "browser")) {
            ws.close(4401, PAIRING_REQUIRED);
            return;
          }
          if (!deps.panelSees(instance, artifact)) {
            ws.close(4404, NO_SUCH_ARTIFACT);
            return;
          }
          const pane: ArtifactSocketEnd = {
            data: {
              artifactId: artifact,
              screen: false,
              ...(caller.kind === "browser"
                ? { agent: true as const, refuses: AGENT_REFUSES }
                : {}),
            },
            send: (message) => ws.send(message),
            close: (code, reason) => ws.close(code, reason),
          };
          panes.set(ws.id, pane);
          if (caller.kind === "owner") {
            deps.holdSocket(ws.id, caller, () =>
              ws.close(4401, PAIRING_REQUIRED)
            );
          }
          deps.listener.socket.open(pane);
        },
        message(ws, message) {
          const pane = panes.get(ws.id);
          if (pane && typeof message === "string") {
            deps.listener.socket.message(pane, message);
          } else if (pane && message instanceof Uint8Array) {
            deps.listener.socket.message(pane, Buffer.from(message));
          }
        },
        close(ws) {
          const pane = panes.get(ws.id);
          panes.delete(ws.id);
          deps.releaseSocket(ws.id);
          if (pane) {
            deps.listener.socket.close(pane);
          }
        },
      })
  );
};
