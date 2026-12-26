/**
 * The previews' lock: a preview origin, a host-mode name or an origin's own
 * port, serves nothing without proof that the request comes from the owner's
 * dashboard or app (host mode's names may be public, behind a tunnel; a port
 * is open to whoever reaches the hub's machine). The proof is the hub's own,
 * and nothing else signs the person in:
 *
 * - **Ticket.** A client the hub already trusts (the dashboard through its
 *   relay, the app with its credential) asks for one
 *   (`POST /api/preview-ticket`): HMAC-signed, bound to the paired device
 *   that asked (none on a trusted hub), good for {@link TICKET_MS} and once.
 *   Tickets minted before this hub process started are refused, since the
 *   record of spent ones is the process's. A ticket only ever opens the
 *   entry: no page, embed or program the hub serves carries one.
 * - **Entry.** `<origin>/__cawco/enter?ticket=…`, on any origin a session,
 *   project or embed holds, spends the ticket and sets the pass, then sends
 *   the client on to `next` (a path on the same origin) when it names one.
 * - **Pass.** One cookie per browser and hub (core preview/routes.ts
 *   `personPassCookie`), a random 256-bit token. On host mode's names its
 *   `Secure` one, set on the domain every name stands under
 *   (`Domain=<pattern's parent>`); on an origin's own port, on that host
 *   alone, which every port of it carries (RFC 6265 §8.5): the `Secure` one
 *   reached over https, else the plain one, since no browser keeps a
 *   `Secure` cookie from plain http. So every preview, embedded preview, frame and
 *   asset there carries the one pass. The hub keeps its sha256 alone
 *   (`preview_passes`), with the device it was given to: a pass stands for
 *   {@link PASS_MS} from its entry, absolute, unless its device is unpaired
 *   or the person revokes it (`DELETE /api/preview-pass`), which locks every
 *   frame at its next request. Every request to a name needs a live one,
 *   WebSocket upgrades too, but the dashboard's ping and the entry itself;
 *   and a socket or a stream of events closes as the one it was opened on
 *   ends (preview-server/standing.ts).
 * - **Own pages.** With a live pass too, a request a page makes is answered
 *   to the pages of that origin alone ({@link strangersRequest}).
 * - **Nothing told.** Without a pass, a name no session holds answers a
 *   stranger exactly as a held one does, and a port's origin is the locked
 *   page as well (preview.ts `atTheLock`), so the
 *   lock tells nobody which ports or sessions exist; only the person's live
 *   pass learns that a name is closed.
 * - **A session's pass.** A session's `artifact_browse` gets a ticket of its
 *   own kind ({@link mintSessionTicket}), signed apart from the person's so
 *   neither opens as the other: bound to the session, naming the origins
 *   that artifact needs (its own, and each embed its page shows), good for
 *   {@link SESSION_PASS_MS} and once; its address loaded again sets nothing,
 *   and leads on for a browser that holds a live pass for that origin,
 *   whichever ticket or person gave it, and for no other. Its entry, on one of
 *   those names, sets that session's own cookie for that artifact
 *   ({@link sessionPassCookie}), beside the person's and never in its place,
 *   so sessions sharing a project's browser each keep theirs, and one with
 *   two artifacts open keeps both. The row keeps the session, and a row per origin of
 *   its scope (`preview_pass_origins`); the pass lapses with its ticket's
 *   end, absolute, and goes with its session, with its artifact, and with the
 *   grant it was read by (preview-passes.ts `revoke`). A request on a name outside its scope is
 *   answered as one with no pass, so it learns nothing of other names.
 * - **A picture's pass.** A picture the hub draws of an artifact itself has
 *   a ticket of its own kind ({@link mintPictureTicket}), which enters
 *   whether or not the artifact's session still runs, on that artifact's
 *   place alone, once. Its pass is a session's in every other way, and goes
 *   as the picture is taken.
 *
 * **What the person's pass is not.** Every port of the host is sent it, so
 * what presents it may be any server the browser visited. It opens the
 * previews to read, and does there what a page's own script may. What the
 * person writes on a page needs the page's write key (core page-writes.ts),
 * which a paired browser's load is given on a mark alone
 * ({@link mintLoadMark}).
 *
 * The port's cookie over plain http carries no `Secure` and no prefix, the
 * one difference: a token on plain http is read by anyone on the path, as
 * the dashboard's own cookie on that host is.
 *
 * The cookie, after OWASP's Session Management cheat sheet
 * (cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html):
 * `__Secure-`, "Use only when subdomain sharing is required", which it is
 * (`__Host-` refuses a `Domain`); `Secure` and `HttpOnly`, so the previewed
 * app never reads it; `SameSite=Lax` ("Session cookies must explicitly set
 * `SameSite=Strict` (preferred) or `SameSite=Lax`"), which every frame
 * carries because a client takes host mode's names only from a page under
 * their domain (core `previewRoute`), so the dashboard and each frame in it
 * are same-site ("A document's "site for cookies" is the top-level origin if
 * and only if the top-level origin is same-site with the document's origin,
 * and with each of the document's ancestor documents' origins", RFC 6265bis
 * §5.2.1); no `Partitioned`, which a same-site frame doesn't need and Safari
 * 18.5–26.1 doesn't support (caniuse.com/mdn-http_headers_set-cookie_partitioned).
 * Its token from a CSPRNG, "at least 128 bits of entropy; prefer 160 bits or
 * more", kept as "a one-way verifier"; its timeout absolute and enforced
 * here; a new pass at every entry that presents no live one, the one presented gone ("the old or
 * previous session ID must be destroyed") within {@link REPLACED_PASS_MS}, for
 * what the browser sent with it before the new cookie reached it.
 *
 * A session's cookie is made the same way, its `Max-Age` its pass's end.
 *
 * The ticket's key is derived from the hub's secret key (secret-box.ts),
 * never stored or configured. Both cookies are among the dashboard's names
 * (core `DASHBOARD_COOKIE`), so the previewed app is never sent them and can
 * never set them.
 */
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { crossSiteRefusal, gatedLineScript } from "@cawco/core/browser-gate";
import { loadOf } from "@cawco/core/page-writes";
import {
  isPersonPass,
  markedPlace,
  PREVIEW_ENTER_PATH,
  PREVIEW_LOCKED_MESSAGE,
  type PreviewTicket,
  personPassCookie,
} from "@cawco/core/preview/routes";
import { DAY_MS } from "@cawco/core/time";
import { GATED_PAGE_WORDS } from "@cawco/core/words/browser";
import { previewWords } from "@cawco/core/words/preview";
import { LOCK, ownPage } from "@cawco/preview/own-page";
import { z } from "zod";
import type { WriteGrant } from "./artifacts/write-key";
import type { LivePass, PreviewPassesDb } from "./db/preview-passes";
import { hubSecrets } from "./secret-box";
import { firstHop } from "./tailnet-https";

/** How long a ticket stands: a client spends it at once, in the load it was asked for. */
const TICKET_MS = 60_000;
/**
 * How long a pass stands from its entry, however it is used: 30 days,
 * absolute (the orchestrator's call on the advisor's model, from OWASP's
 * absolute timeout). Past it the next load is locked, and the dashboard or
 * the app enters again with a new ticket, unseen.
 */
const PASS_MS = 30 * DAY_MS;
/**
 * How long a session's pass stands from its ticket's minting, however it is
 * used: 15 minutes, absolute (the orchestrator's call; a session mints
 * another whenever it needs one).
 */
export const SESSION_PASS_MS = 15 * 60_000;
/**
 * How long a pass stands once an entry has replaced it: what the browser sent
 * before the new cookie reached it. A page whose link stood down enters again
 * as the hub comes back (PreviewPane `enterAgain`), its socket's backoff going
 * on meanwhile, and one handshake sent with the old cookie as the entry landed
 * was refused 401. Our call: longer than a request in flight, too short to
 * matter to a pass someone else holds.
 */
const REPLACED_PASS_MS = 10_000;
/** How often a pass's last use is written, at most (hub-auth.ts writes a device's the same way). */
const TOUCH_EVERY_MS = 60_000;
const KEY_LABEL = "cawco preview access v1";
const LEADING_SLASHES = /^\/+/u;
/** Tickets older than this process are refused: the spent ones it remembers are its own. */
const STARTED_AT = Date.now();

let macKey: Buffer | undefined;
const keyOf = (): Buffer => {
  macKey ??= hubSecrets().derive(KEY_LABEL);
  return macKey;
};

/** A ticket's kind, signed into its MAC: the person's opens only as the person's, a session's only as a session's, a picture's only as a picture's, a load's mark only as one, a kept file's key only as one. */
type TicketKind = "ticket" | "session" | "picture" | "load" | "kept";

const mac = (kind: TicketKind, body: string): string =>
  createHmac("sha256", keyOf()).update(`${kind}.${body}`).digest("base64url");

const sha256 = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

/** What every ticket's body holds. */
const BaseBodySchema = z.object({
  /** When it stops standing, ms epoch. */
  e: z.number(),
  /** When it was minted, ms epoch. */
  i: z.number(),
  /** Its one-time name. */
  n: z.string(),
});

/** The person's ticket. */
const TicketBodySchema = BaseBodySchema.extend({
  /** The paired device it was given to; null on a trusted hub, which pairs none. */
  d: z.string().nullable(),
  /** The sha256 of the page key that asked for it (hub-auth.ts); null for a caller that has none. */
  k: z.string().nullable(),
});
type TicketBody = z.infer<typeof TicketBodySchema>;

/** A load's mark: the ticket's or the ask's own words, and the one load it is for. */
const LoadBodySchema = TicketBodySchema.extend({
  /** The artifact it loads, where the hub was asked for that one's address. */
  a: z.string().optional(),
  /** It loads where no other window reaches it (core page-writes.ts): in the dashboard's frame, as it said on asking, or in the app's web view. */
  alone: z.boolean().optional(),
  /** The one origin (its key) it is for: where the entry sends the browser on to, or the artifact's address. */
  o: z.string().optional(),
});

/** Who asks for a ticket or a load: a paired device and its page's key, each null where there is none. */
export interface Asker {
  deviceId: string | null;
  page: string | null;
}

/** A ticket into the origins it names, a session's and a picture's alike. */
const ScopedBodySchema = BaseBodySchema.extend({
  /** The session it was given to. */
  a: z.string(),
  /** The origins (their keys) its pass opens. */
  s: z.array(z.string()),
});

/** A session's ticket (`artifact_browse`). */
const SessionTicketBodySchema = ScopedBodySchema.extend({
  /** The artifact it was given for (db/schema.ts `previewPasses.artifactId`). */
  w: z.string(),
  /** Its session reads the artifact as it enters, or enters no more; absent for one it was handed, or made. */
  r: z.literal(true).optional(),
});
type SessionTicketBody = z.infer<typeof SessionTicketBodySchema>;

/** A picture's ticket ({@link mintPictureTicket}): `a` the session whose artifact it draws. */
const PictureTicketBodySchema = ScopedBodySchema.extend({
  /** The one place it enters, a path on its origin: the artifact's. */
  p: z.string(),
});
type PictureTicketBody = z.infer<typeof PictureTicketBodySchema>;

/** `ticket`'s body when the hub signed it as `kind`; null otherwise. */
const opened = <S extends z.ZodType>(
  ticket: string,
  kind: TicketKind,
  schema: S
): z.output<S> | null => {
  const dot = ticket.indexOf(".");
  if (dot < 1) {
    return null;
  }
  const body = ticket.slice(0, dot);
  const want = Buffer.from(mac(kind, body));
  const got = Buffer.from(ticket.slice(dot + 1));
  if (want.length !== got.length || !timingSafeEqual(want, got)) {
    return null;
  }
  try {
    return schema.parse(
      JSON.parse(Buffer.from(body, "base64url").toString("utf8"))
    );
  } catch {
    return null;
  }
};

/** Spent tickets and load marks by their one-time name, kept until they would have lapsed anyway. */
const spent = new Map<string, number>();

/** Spends the one-time name `name`, good until `lapses`: false when it was spent already. */
const spendName = (name: string, lapses: number, now: number): boolean => {
  for (const [one, until] of spent) {
    if (until <= now) {
      spent.delete(one);
    }
  }
  if (spent.has(name)) {
    return false;
  }
  spent.set(name, lapses);
  return true;
};

/** `body` signed as `kind`. */
const signed = (kind: TicketKind, body: object): string => {
  const encoded = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${encoded}.${mac(kind, encoded)}`;
};

/** A ticket into the previews for `asker`. */
export const mintTicket = ({ deviceId, page }: Asker): PreviewTicket => {
  const minted = Date.now();
  const expiresAt = minted + TICKET_MS;
  const body: TicketBody = {
    d: deviceId,
    k: page,
    n: randomBytes(16).toString("base64url"),
    i: minted,
    e: expiresAt,
  };
  return { ticket: signed("ticket", body), expiresAt };
};

/**
 * A ticket for session `instanceId`'s own browser to open `artifact`, into
 * the origins `scope` names (their keys) alone: its pass lapses when the
 * ticket would have, {@link SESSION_PASS_MS} from now. `whileRead`: it enters
 * only while its session reads the artifact ({@link PassLock.sessionReads}).
 */
export const mintSessionTicket = (
  instanceId: string,
  { artifact, whileRead }: { artifact: string; whileRead: boolean },
  scope: string[],
  now = Date.now()
): PreviewTicket => {
  const expiresAt = now + SESSION_PASS_MS;
  const body: SessionTicketBody = {
    a: instanceId,
    ...(whileRead ? { r: true } : {}),
    s: scope,
    w: artifact,
    n: randomBytes(16).toString("base64url"),
    i: now,
    e: expiresAt,
  };
  return { ticket: signed("session", body), expiresAt };
};

/**
 * A ticket for one picture the hub draws of an artifact of session
 * `instanceId`'s, on its own machine: it enters `place` (the artifact's path)
 * alone, on the origins `scope` names, once, and whether or not that session
 * still runs. `pass` names the pass it gives, for the picture's end to take
 * (preview-passes.ts `revoke`).
 */
export const mintPictureTicket = (
  instanceId: string,
  place: string,
  scope: string[],
  now = Date.now()
): PreviewTicket & { pass: string } => {
  const expiresAt = now + SESSION_PASS_MS;
  const body: PictureTicketBody = {
    a: instanceId,
    p: pathOf(place),
    s: scope,
    n: randomBytes(16).toString("base64url"),
    i: now,
    e: expiresAt,
  };
  return { ticket: signed("picture", body), expiresAt, pass: body.n };
};

/** `place`'s path alone, without its query or hash. */
const pathOf = (place: string): string =>
  new URL(place, "http://preview.invalid").pathname;

/**
 * How long a load's mark stands: the entry's redirect is followed at once.
 * Our call, a ticket's own life.
 */
const LOAD_MARK_MS = TICKET_MS;

/**
 * A mark that a document load is the person's own (core `LOAD_MARK_PARAM`):
 * the one an entry sends the browser on to, minted as `asker`'s ticket is
 * spent, or a frame of an artifact, minted as the dashboard asks where to
 * load it. Signed apart from every ticket, good for {@link LOAD_MARK_MS} and
 * once, and bound to that device and to `to`, the artifact or the origin:
 * both for a load that stands alone (`alone`, core page-writes.ts), which
 * plain http's pages are ticketed by and by nothing else.
 * For a paired browser it is the only thing that makes a load the person's:
 * the pass is sent to every port of its host and the rest of a request is
 * whatever its sender writes, so a mark is minted for a request that showed
 * the page's key and never for a pass. A top-level load has one only as a
 * tab sent round comes back (preview-server/serve.ts `sentRound`, dashboard
 * routes/artifact/[id]): the page it goes by opens a window no page's script
 * keeps (its `Cross-Origin-Opener-Policy`), so a load that carries it is one
 * no other script of the page's origin holds (core page-writes.ts).
 */
export const mintLoadMark = (
  { deviceId, page }: Asker,
  to: { alone?: boolean; artifact?: string; origin?: string },
  now = Date.now()
): string => {
  const body: z.infer<typeof LoadBodySchema> = {
    ...(to.artifact === undefined ? {} : { a: to.artifact }),
    ...(to.origin === undefined ? {} : { o: to.origin }),
    ...(to.alone ? { alone: true } : {}),
    d: deviceId,
    k: page,
    n: randomBytes(16).toString("base64url"),
    i: now,
    e: now + LOAD_MARK_MS,
  };
  return signed("load", body);
};

/**
 * What a load on origin `origin` is granted by `mark` (core
 * `LOAD_MARK_PARAM`), spent now, where it is a live one for the device the
 * person's `pass` was given to; null for a forged, lapsed or spent one, a
 * session's pass, another device's, or another origin's.
 */
export const spendLoadMark = (
  mark: string,
  pass: Pick<LivePass, "deviceId" | "instanceId">,
  origin: string,
  now = Date.now()
): (WriteGrant & { alone: boolean }) | null => {
  const body = opened(mark, "load", LoadBodySchema);
  return body &&
    pass.instanceId === null &&
    pass.deviceId === body.d &&
    (body.o ?? origin) === origin &&
    body.e > now &&
    body.i >= STARTED_AT &&
    spendName(body.n, body.e, now)
    ? {
        alone: body.alone === true,
        page: body.k,
        ...(body.a === undefined ? {} : { artifact: body.a }),
      }
    : null;
};

/** Why an entry did not open the door, in a word the journal carries. */
export type TicketRefusal =
  | "forged"
  | "expired"
  | "spent"
  | "unpaired"
  /** A session's or a picture's ticket spent on a name outside its scope, or a picture's on another place than its artifact's. */
  | "outside"
  /** A session's ticket whose session has ended. */
  | "ended"
  /** A session's ticket for an artifact it reads no more. */
  | "unread";

/**
 * The origins a session's ticket opens, its own first (the artifact's,
 * `mintSessionTicket`'s scope), read and not spent; null for a person's
 * ticket or one that opens nothing now (forged, expired, spent). An entry
 * on a port that holds none of them (the address went stale as the
 * origin's port moved on) is sent on to where the first stands now.
 */
export const sessionTicketScope = (
  ticket: string,
  now = Date.now()
): string[] | null => {
  const body = opened(ticket, "session", SessionTicketBodySchema);
  if (!body || body.e <= now || body.i < STARTED_AT || spent.has(body.n)) {
    return null;
  }
  return body.s;
};

/** Spends `ticket`: who it was given to, or why it opens nothing. */
const spendTicket = (
  ticket: string,
  now: number
):
  | Asker
  | { session: SessionTicketBody | PictureTicketBody }
  | { refused: TicketRefusal } => {
  const person = opened(ticket, "ticket", TicketBodySchema);
  const session =
    opened(ticket, "session", SessionTicketBodySchema) ??
    opened(ticket, "picture", PictureTicketBodySchema);
  const body = person ?? session;
  const spender = person
    ? { deviceId: person.d, page: person.k }
    : session && { session };
  if (!(body && spender)) {
    return { refused: "forged" };
  }
  if (body.e <= now || body.i < STARTED_AT) {
    return { refused: "expired" };
  }
  if (!spendName(body.n, body.e, now)) {
    return { refused: "spent" };
  }
  return spender;
};

/** The lock as a request meets it: where its pass is set, and where a pass is read and its use written. */
export interface PassCheck {
  /**
   * Host mode's names: the domain every name of the pattern stands under
   * (core `hostModeDomain`). Null on an origin's own port, whose pass is set
   * on the host it was reached at alone.
   */
  domain: string | null;
  passes: Pick<PreviewPassesDb, "live" | "person" | "touch">;
}

/** The lock as an entry meets it, on the hub: where passes are kept, and which sessions still run. */
export interface PassLock extends PassCheck {
  /** This hub's id, which its pass cookie is named for. */
  hubId: string;
  passes: PreviewPassesDb;
  /** Whether session `instanceId` still runs: a session's ticket opens nothing once it ended. */
  sessionLive: (instanceId: string) => boolean;
  /** Whether session `instanceId` reads artifact `artifactId` (artifacts service `reads`): what was granted may have been taken back since. */
  sessionReads: (instanceId: string, artifactId: string) => boolean;
}

/** The prefix of each session's own pass cookie, `Secure` or over plain http: among the dashboard's names (core `DASHBOARD_COOKIE`). */
const SESSION_PASS_PREFIX = "__Secure-cawco-session-pass-";
const PORT_SESSION_PASS_PREFIX = "cawco-preview-session-pass-";

/**
 * Session `instanceId`'s pass cookie for what `what` names, an artifact by
 * its id (a picture's pass by its own): a name for each, so sessions sharing
 * a project's browser (one cookie jar) keep their own passes, a session that
 * opens a second artifact keeps the first's, and one that opens the first
 * again, whatever its page shows by then, has the new pass in place of the
 * old. `secure` false on a port reached over plain http.
 */
const sessionPassCookie = (
  instanceId: string,
  what: string,
  secure: boolean
): string =>
  `${secure ? SESSION_PASS_PREFIX : PORT_SESSION_PASS_PREFIX}${instanceId}-${what}`;

/** Whether a pass set in answer to `request` is `Secure`: always on host mode's names, on a port when it was reached over https. */
const secureFor = (request: Request, lock: PassCheck): boolean =>
  lock.domain !== null || new URL(request.url).protocol === "https:";

/** The sha256 of each token `request` presents under a cookie name `named` takes. */
const tokensUnder = (
  request: Request,
  named: (name: string) => boolean
): string[] => {
  const header = request.headers.get("cookie");
  if (!header) {
    return [];
  }
  const hashes: string[] = [];
  for (const pair of header.split(";")) {
    const at = pair.indexOf("=");
    if (at > 0 && named(pair.slice(0, at).trim())) {
      const token = pair.slice(at + 1).trim();
      if (token) {
        hashes.push(sha256(token));
      }
    }
  }
  return hashes;
};

/** The sha256 of each of the person's pass tokens `request` presents (a browser may hold an older one beside it). */
export const presentedPasses = (request: Request): string[] =>
  tokensUnder(request, isPersonPass);

/** Whether `request` presents a live pass of the person's own, given to `deviceId`: a frame it loads is let in. */
export const holdsPass = (
  request: Request,
  passes: Pick<PreviewPassesDb, "live">,
  deviceId: string | null
): boolean =>
  presentedPasses(request).some((hash) => {
    const pass = passes.live(hash, new Date(), undefined);
    return pass?.instanceId === null && pass.deviceId === deviceId;
  });

/** When each pass's last use was written, by its id. */
const touched = new Map<string, number>();

/**
 * The live pass `request` carries that opens origin `key`, the person's or
 * a session's, or null (db/preview-passes.ts `live`: the person's pass
 * opens every name, and alone learns of a name nobody holds, `key`
 * undefined; a session's opens the names of its scope): its last use
 * written at most once a minute.
 */
export const passOf = (
  request: Request,
  lock: PassCheck,
  key: string | undefined,
  now = Date.now()
): LivePass | null => {
  const presented = tokensUnder(
    request,
    (name) =>
      isPersonPass(name) ||
      name.startsWith(SESSION_PASS_PREFIX) ||
      name.startsWith(PORT_SESSION_PASS_PREFIX)
  );
  for (const hash of presented) {
    const row = lock.passes.live(hash, new Date(now), key);
    if (row) {
      if (now - (touched.get(row.id) ?? 0) > TOUCH_EVERY_MS) {
        touched.set(row.id, now);
        lock.passes.touch(row.id, new Date(now));
      }
      return row;
    }
  }
  return null;
};

/**
 * Why the lock refuses `request`, whatever pass it carries, for the journal
 * (`refused`) and for whoever made it (`words`): a preview answers
 * its own pages alone (core browser-gate.ts `crossSiteRefusal`). Null for one
 * a page of this origin made, a navigation (a dashboard's frame, a link), and
 * a client that is no page, which says neither `Sec-Fetch-Site` nor `Origin`.
 *
 * The page's own is what the browser calls `same-origin`, whatever its
 * `Origin` reads (a form's is `null` under a page's own `no-referrer`).
 * Where it says nothing (plain http, a socket), its `Origin` names the host
 * and port this one was reached at, here or at the hop before (the agent's
 * relay, hub-loopback.ts), a listener's own scheme being no part of it: an
 * upgrade is read as it came (tailnet-https.ts `asReached`). An `Origin` of
 * `null` alone names no page, and the answer says so.
 */
export const strangersRequest = (
  request: Request
): { refused: string; words: string } | null => {
  const { headers, method, url } = request;
  const at = new URL(url);
  const origin = headers.get("origin");
  const from = origin === null ? undefined : URL.parse(origin)?.host;
  const site = headers.get("sec-fetch-site");
  const own =
    site === "same-origin" ||
    from === at.host ||
    (from !== undefined && from === firstHop(headers, "x-forwarded-host"));
  const refused = crossSiteRefusal(
    method,
    (name) => headers.get(name),
    own && origin !== null ? origin : at.origin
  );
  if (!refused) {
    return null;
  }
  return origin === "null" && site === null
    ? {
        refused: "a request that names no page (Origin: null)",
        words: previewWords.pageUnnamed,
      }
    : { refused, words: previewWords.ownPagesOnly };
};

/** What a kept file's key names. */
const KeptBodySchema = z.object({
  /** The design whose build's files it opens; null for CawCo's own files. */
  a: z.string().nullable(),
  /** The paired device it was given to; null on a trusted hub. */
  d: z.string().nullable(),
  /** Written into the documents that carry a ticket alone ({@link keptKeyFor}). */
  t: z.literal(true).optional(),
});

/**
 * The key a page's addresses of kept files carry (core `KEPT_PATH`), for
 * `artifact`'s build or CawCo's own files (null), given to the person's
 * pass `pass`: the same for one device each time, so the browser finds what
 * it kept. `ticketed`: for a document that carries a ticket, which no
 * program that holds the pass is ever served, so what held the port before
 * never knew the address to leave a file of its own at. Null for a
 * session's pass, whose browser loads each file from the page's own origin.
 */
export const keptKeyFor = (
  pass: LivePass | null,
  artifact: string | null,
  ticketed = false
): string | null =>
  pass && pass.instanceId === null
    ? signed("kept", {
        a: artifact,
        d: pass.deviceId,
        ...(ticketed ? { t: true as const } : {}),
      } satisfies z.output<typeof KeptBodySchema>)
    : null;

/** What `key` opens (`artifact`, null for CawCo's own scripts), while the device it was given to still holds a pass; null for any other. */
export const keptOpened = (
  key: string,
  lock: PassCheck
): { artifact: string | null } | null => {
  const body = opened(key, "kept", KeptBodySchema);
  return body && lock.passes.person(body.d, new Date())
    ? { artifact: body.a }
    : null;
};

/**
 * `next` as a path on the request's own origin, less the load it was asked at
 * (core `underLoad`: the app enters again at the address its last load was
 * sent to); one that names another origin, or the entry, is the root. It is
 * read by the URL parser, as the browser reads it, and starts with one `/`.
 */
const placeOf = (url: URL, next: string): string => {
  const at = next.startsWith("/") ? URL.parse(next, url.origin) : null;
  if (at?.origin !== url.origin) {
    return "/";
  }
  const path = (loadOf(at.pathname)?.place ?? at.pathname).replace(
    LEADING_SLASHES,
    "/"
  );
  return path === PREVIEW_ENTER_PATH ? "/" : `${path}${at.search}${at.hash}`;
};

/**
 * What a preview name answers without a pass: 401, the preview's own page
 * (preview own-page.ts) for a person who opened it in a tab of its own (an
 * agent's browser reads the call that enters it, `GATED_PAGE_WORDS.locked`),
 * and a word to the frame's parent (core `PREVIEW_LOCKED_MESSAGE`), so the
 * dashboard enters again. Nothing in it is the app's, so any parent may hear
 * it. `scripts`: more of CawCo's own on it.
 */
export const lockedResponse = (scripts = ""): Response =>
  new Response(
    ownPage({
      line: previewWords.lockedLine,
      meta: '<meta name="cawco-preview-locked" content="1">',
      scripts: `${gatedLineScript("p", GATED_PAGE_WORDS.locked)}<script>if(window.parent!==window)window.parent.postMessage({type:${JSON.stringify(PREVIEW_LOCKED_MESSAGE)}},"*")</script>${scripts}`,
      picture: LOCK,
      title: previewWords.lockedTitle,
    }),
    {
      status: 401,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );

/**
 * The pass a spent ticket gives: the person's, for {@link PASS_MS}, under
 * the person's cookie; a session's, to its ticket's end and on its scope
 * alone, under the session's cookie for that artifact. Each replaces the one the
 * browser presented under the same cookie, and no other.
 */
const passFor = (
  request: Request,
  spending: Asker | { session: SessionTicketBody | PictureTicketBody },
  now: number,
  secure: boolean,
  hubId: string
) => {
  if ("session" in spending) {
    const { a: instanceId, s: scope, e: expiresAt } = spending.session;
    const artifactId = "w" in spending.session ? spending.session.w : null;
    const cookie = sessionPassCookie(
      instanceId,
      artifactId ?? spending.session.n,
      secure
    );
    return {
      cookie,
      expiresAt,
      held: {
        artifactId,
        deviceId: null,
        instanceId,
        opens: scope,
      },
      replacing: tokensUnder(request, (name) => name === cookie)[0] ?? null,
    };
  }
  const cookie = personPassCookie(hubId, secure);
  return {
    cookie,
    expiresAt: now + PASS_MS,
    held: {
      artifactId: null,
      deviceId: spending.deviceId,
      instanceId: null,
      opens: "every" as const,
    },
    replacing: tokensUnder(request, (name) => name === cookie)[0] ?? null,
  };
};

/** On an entry's address, that its page asked it again once ({@link ASKS_AGAIN}). */
const AGAIN_PARAM = "again";
/**
 * The locked page of a session's spent ticket asks its address again, once,
 * a moment later: a browser that loads one address twice at a time sends the
 * second load before the first's answer has given it the pass. Our call, the
 * moment an answer on its way takes.
 */
const ASKS_AGAIN = `<script>{const u=new URL(location.href);if(!u.searchParams.has(${JSON.stringify(AGAIN_PARAM)})){u.searchParams.set(${JSON.stringify(AGAIN_PARAM)},"1");setTimeout(()=>location.replace(u.href),500)}}</script>`;

/**
 * An entry whose `ticket` opens nothing now: the locked page and the
 * refusal's word, unless it is a session's and the browser holds a live pass
 * for origin `key`, whichever ticket gave it: that pass opens the origin by
 * itself, so the browser is sent on to `next`, and nothing is set. A browser
 * loads an address more than once (Safari ahead of the person, a tab put
 * back), and at the same time ({@link ASKS_AGAIN}). The person's own spent
 * ticket stays refused: the dashboard then enters with a new one, whose load
 * is marked as theirs.
 */
const refusedEntry = (
  request: Request,
  ticket: string,
  refused: TicketRefusal,
  lock: PassCheck,
  key: string,
  now: number
): { response: Response; refused: TicketRefusal | null } => {
  const url = new URL(request.url);
  if (!opened(ticket, "session", SessionTicketBodySchema)) {
    return { refused, response: lockedResponse() };
  }
  return passOf(request, lock, key, now)
    ? {
        refused: null,
        response: entered(url, url.searchParams.get("next"), null, {}),
      }
    : {
        refused,
        response: lockedResponse(refused === "spent" ? ASKS_AGAIN : ""),
      };
};

/** Why `ticket`, a session's or a picture's, does not enter origin `key` now; null where it does. */
const keptOut = (
  ticket: SessionTicketBody | PictureTicketBody,
  lock: PassLock,
  key: string
): TicketRefusal | null => {
  if (!ticket.s.includes(key)) {
    return "outside";
  }
  if (!("w" in ticket)) {
    return null;
  }
  if (!lock.sessionLive(ticket.a)) {
    return "ended";
  }
  return ticket.r && !lock.sessionReads(ticket.a, ticket.w) ? "unread" : null;
};

/**
 * `GET /__cawco/enter?ticket=…[&next=<path>]` on a held name or port (origin
 * `key`): a new pass, the one the browser presented under the same cookie
 * gone shortly ({@link REPLACED_PASS_MS}), unless that one is the person's
 * and still live, which stays; and a redirect to `next`, or a bare 204 when
 * it names none (an entry made beside a frame); else the locked page and
 * the refusal's word for the journal. A session's ticket enters only on a
 * name of its scope, and only while its session runs and reads the artifact; a picture's on a name
 * of its scope, for its artifact's place alone, its session running or not.
 * A session's ticket spent already, loaded by the browser it let in, sends
 * it on to `next` and sets nothing ({@link refusedEntry}).
 */
export const enter = (
  request: Request,
  lock: PassLock,
  key: string,
  now = Date.now()
): { response: Response; refused: TicketRefusal | null } => {
  const url = new URL(request.url);
  const ticket = url.searchParams.get("ticket") ?? "";
  const spending = spendTicket(ticket, now);
  if ("refused" in spending) {
    return refusedEntry(request, ticket, spending.refused, lock, key, now);
  }
  const kept = "session" in spending && keptOut(spending.session, lock, key);
  if (kept) {
    return { response: lockedResponse(), refused: kept };
  }
  const next = url.searchParams.get("next");
  const picture =
    "session" in spending && "p" in spending.session ? spending.session : null;
  if (picture && pathOf(placeOf(url, next ?? "/")) !== picture.p) {
    return { response: lockedResponse(), refused: "outside" };
  }
  const secure = secureFor(request, lock);
  const pass = passFor(request, spending, now, secure, lock.hubId);
  // The person's entry marks the load it sends the browser on to as theirs.
  // One that shows no page key is the app's, whose web view opens no window that could hold its page (PreviewController.swift), or a trusted hub's.
  const mark =
    "session" in spending
      ? null
      : mintLoadMark(
          spending,
          { alone: spending.page === null, origin: key },
          now
        );
  // The person's live pass the browser presents stays: an entry made beside
  // it (another tab, another origin of the same host) spends its ticket and
  // sets nothing, so no tab's entry rotates the pass another tab holds.
  if (
    !("session" in spending) &&
    presentedPasses(request).some((held) =>
      lock.passes.live(held, new Date(now), key)
    )
  ) {
    return { refused: null, response: entered(url, next, mark, {}) };
  }
  const token = randomBytes(32).toString("base64url");
  const given = lock.passes.open(
    {
      id: picture?.n ?? randomUUID(),
      tokenHash: sha256(token),
      ...pass.held,
      createdAt: new Date(now),
      lastSeenAt: new Date(now),
      expiresAt: new Date(pass.expiresAt),
    },
    pass.replacing
      ? {
          tokenHash: pass.replacing,
          until: new Date(now + REPLACED_PASS_MS),
        }
      : null
  );
  if (!given) {
    return { response: lockedResponse(), refused: "unpaired" };
  }
  const maxAge = Math.ceil((pass.expiresAt - now) / 1000);
  return {
    refused: null,
    response: entered(url, next, mark, {
      "set-cookie": `${pass.cookie}=${token}; ${lock.domain === null ? "" : `Domain=${lock.domain}; `}Path=/; Max-Age=${maxAge}; ${secure ? "Secure; " : ""}HttpOnly; SameSite=Lax`,
    }),
  };
};

/**
 * An entry's answer: on to `next` (a path on `url`'s origin) when it names
 * one, the person's load `mark` on it (core `LOAD_MARK_PARAM`) when there is
 * one, else a bare 204; with `headers` (the pass's cookie, when one is set).
 */
const entered = (
  url: URL,
  next: string | null,
  mark: string | null,
  headers: Record<string, string>
): Response => {
  const all = { ...headers, "cache-control": "no-store" };
  if (next === null) {
    return new Response(null, { status: 204, headers: all });
  }
  return new Response(null, {
    status: 302,
    headers: {
      ...all,
      location: markedPlace(url.origin, placeOf(url, next), mark ?? undefined),
    },
  });
};
