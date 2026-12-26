/**
 * The asks the person answers by an act past their card, as each card, the
 * hub's record (asks.ts) and the frame that carries it (frames.ts) read
 * them: a browser to take over, and a sign-in to a fleet MCP server.
 */
import type { BrowserKey } from "./browser";

/**
 * A browser ask (Projects spec §5.11): a session asks the person to take
 * over its project's browser, with one sentence of reason and the page's
 * origin. It parks as a `permission_request` for `BROWSER_ASK_TOOL`
 * carrying this beside the tool's input, so it lands in Needs you, the
 * transcript and push as every ask does. Take over answers it as taken
 * (`POST /api/browsers/:key/takeover`); Decline denies it with the person's
 * words. The tool's call answered as it asked: the session is told by a
 * message once the person hands back, or declines (core asks.ts).
 */
/** Who keeps a sign-in made in an agent's browser: the asking agent alone, its project, or every project. */
export type SignInShare = "agent" | "project" | "everyone";

export interface BrowserAskFrame {
  /** The browser artifact in the asking session's panel: Take over opens the panel on it. */
  artifactId: string;
  key: BrowserKey;
  /** The machine the browser runs on: the asking session's. */
  machineId: string;
  /** The page's origin the agent named, `scheme://host[:port]`. */
  origin: string;
  /** One sentence: what the person is needed for. */
  reason: string;
  /** Said of a sign-in alone: who the agent asks may keep it, and why when that is not its project. */
  share?: { share: SignInShare; why?: string };
  /** What the page's site is, in a few words ("Porkbun, the domain registrar"); absent on an ask put before agents said it. */
  site?: string;
}

/**
 * The access a sign-in may ask of its provider: what its scopes let an agent
 * do there. `read` is the server's read scopes alone; `write`, every scope it
 * names.
 */
export type ConnectAccess = "read" | "write";

/** One access a connect ask offers, and the provider's scopes it asks for. */
export interface ConnectAccessSet {
  access: ConnectAccess;
  scopes: string[];
}

/**
 * A connect ask: a session asks the person to sign the hub in to one of the
 * fleet's MCP servers that signs in with OAuth (Configure › MCP), so the
 * session gets its tools. It parks as a `permission_request` for
 * `CONNECT_ASK_TOOL` carrying this beside the tool's input. Connect
 * starts the hub's sign-in (`POST /api/fleet/mcp/:name/sign-in` with its
 * `requestId` and `access`) in a tab of its own; the hub keeps the
 * credential, and its sign-in landing answers the ask. Not now declines it.
 * The tool's call answered as it asked: the session is told by a message
 * what the answer came to (core asks.ts).
 *
 * It stands as a card in the session's transcript at the call that asked
 * it; the message its answer arrives as is its record there.
 */
export interface ConnectAskFrame {
  /**
   * The access Connect asks the provider for: the one the agent named, a
   * reconnect's held from the sign-in that ended, or the server's one; null
   * for a server that names no scopes.
   */
  access: ConnectAccess | null;
  /** Asked again: the server's sign-in ended (`auth.ended`), its access held. */
  again: boolean;
  /** One sentence: why the session needs it. */
  reason: string;
  /** The fleet MCP server, as Configure › MCP names it. */
  server: string;
  /** The provider's sign-in address (its authorization endpoint), shown whole before anything opens. */
  url: string;
}

/** What a connect ask is answered with. */
export type ConnectAnswer =
  | {
      outcome: "connected";
      server: string;
      /** As whom the provider signed the hub in, when it said. */
      as: string | null;
      /** The access the sign-in was made with, when it was known. */
      access: ConnectAccess | null;
    }
  | { outcome: "declined"; server: string; words: string };
