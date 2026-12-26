/**
 * A dashboard's first frames, as its socket opens: the board (board.ts
 * `firstFrame`), whole or what moved since the version it named, followed
 * by every project, the shell's state for this page (the person, what
 * waits on you, the limits and spend, the relay), an update about to
 * restart the hub, when one is, and
 * Recent's stored transcripts. Then the fleet's browsers, whole, to a page on this wire: a
 * browser view paints from them and follows each `browser_list` frame
 * after, never polling; and the sign-ins the person shared
 * (kept-sign-ins.ts), to their own sockets. Then each passkey QR still in time, which the
 * take-over view draws over its stream.
 */
import type { HubEnvelope } from "@cawco/core/envelopes";
import { syncSection } from "@cawco/core/loop-watch";
import { WIRE_PROTOCOL } from "@cawco/core/stream";
import type { HubContext } from "./hub-context";
import type { AuthSocket } from "./hub-shapes";
import { projectsListed } from "./routes/projects";
import type { ClientSocket } from "./wire-socket";

type DashboardGreetingContext = Pick<
  HubContext,
  | "board"
  | "browsers"
  | "caps"
  | "db"
  | "projectOut"
  | "hubBuild"
  | "hubRun"
  | "keptSignIns"
  | "moves"
  | "owedAfterBoard"
  | "shellNow"
  | "pulses"
  | "sendToClient"
  | "storedRecent"
>;

/** `held`: the board the dashboard named (core `BOARD_HELD_PARAM`), sent what moved since it when it is of this hub's run. */
export const createDashboardGreeting =
  (ctx: DashboardGreetingContext) =>
  (
    ws: AuthSocket<ClientSocket>,
    older: boolean,
    held: { hubRun: string; version: number } | undefined
  ): void => {
    syncSection("dashboard greeted: board", () => {
      const { changes, version } = ctx.board.firstFrame(
        held && held.hubRun === ctx.hubRun && !older ? held.version : undefined
      );
      ctx.sendToClient(ws, {
        verb: "frames",
        machineId: "",
        payload: {
          kind: "instances",
          protocol: WIRE_PROTOCOL,
          // `hubBuild` lets a client tell a hub that is behind from a
          // machine that is.
          hubBuild: ctx.hubBuild,
          // The numbering this socket's streams count in: a page of the
          // same run resumes from its `seq`.
          hubRun: ctx.hubRun,
          version,
          // A screen that connects is handed every move; each change after
          // arrives on the `moves` frame.
          moves: ctx.moves.table(),
          // Seed now-state once per connection; updates have per-session frames.
          pulses: Object.fromEntries(ctx.pulses),
          ...changes,
        },
      } satisfies HubEnvelope<"frames">);
    });
    // Then every project, whole, this once: a page takes its projects from
    // here and reads them again only on `projects.changed`. Read by the page
    // after its socket opened instead, a change between the server's read
    // for its first paint and the socket was heard by nobody.
    syncSection("dashboard greeted: projects", () => {
      ctx.sendToClient(ws, {
        verb: "frames",
        machineId: "hub",
        payload: { kind: "projects", projects: projectsListed(ctx) },
      } satisfies HubEnvelope<"frames">);
    });
    // Then the shell's state, whole, for this page (server.ts `shellNow`):
    // what its first screen shows past the board, kept from here by the
    // frames that carry each.
    syncSection("dashboard greeted: shell", () => {
      for (const payload of ctx.shellNow(ws)) {
        ctx.sendToClient(ws, {
          verb: "frames",
          machineId: "hub",
          payload,
        } satisfies HubEnvelope<"frames">);
      }
    });
    syncSection("dashboard greeted: owed frames", () => {
      for (const payload of ctx.owedAfterBoard()) {
        ctx.sendToClient(ws, {
          verb: "frames",
          machineId: "hub",
          payload,
        } satisfies HubEnvelope<"frames">);
      }
    });
    // Then Recent's stored transcripts, whole, this once: each `stored`
    // frame after carries only what moved (stored-recent.ts).
    syncSection("dashboard greeted: stored transcripts", () => {
      const { rows, transcripts } = ctx.storedRecent.now();
      ctx.sendToClient(ws, {
        verb: "frames",
        machineId: "hub",
        payload: {
          kind: "stored",
          whole: true,
          rows: { upserts: rows, removed: [] },
          transcripts: { upserts: transcripts, removed: [] },
        },
      } satisfies HubEnvelope<"frames">);
    });
    if (!older) {
      syncSection("dashboard greeted: browsers", () => {
        ctx.sendToClient(ws, {
          verb: "frames",
          machineId: "hub",
          payload: { kind: "browser_list", browsers: ctx.browsers.list() },
        } satisfies HubEnvelope<"frames">);
        // The person's own: an agent's browser is sent none (person-acts.ts).
        ctx.sendToClient(ws, {
          verb: "frames",
          machineId: "hub",
          payload: { kind: "kept_sign_ins", signIns: ctx.keptSignIns.list() },
        } satisfies HubEnvelope<"frames">);
        // Then each passkey QR still in time, so a page opened or reloaded
        // after the prompt appeared still shows it over the take-over.
        for (const payload of ctx.browsers.passkeyQrs()) {
          ctx.sendToClient(ws, {
            verb: "frames",
            machineId: "hub",
            payload,
          } satisfies HubEnvelope<"frames">);
        }
      });
    }
  };
