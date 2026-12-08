/**
 * How a page's answers stay the person's own (the owner, 2026-12-08: "Only
 * my presses"): no script on the page writes a pick, an answer, a note or a
 * Send, whatever it patches or opens.
 *
 * The hub keeps a page's `state` only from a doc socket, and takes a Send
 * only from a request, that carries the page's write key: an HMAC of the
 * artifact's id under a key derived from the hub's secret (hub
 * artifacts/write-key.ts). The key is never on the page's document, where a
 * script of its origin could read it. The overlay runs first of all
 * (preview proxy.ts `overlayAt`): its witness takes the browser's own
 * functions, stands a setter ({@link WRITE_KEY_GLOBAL}) no script can
 * replace, and starts the doc's worker, a realm the page cannot script,
 * which opens the socket and posts the Send itself (preview overlay
 * witness.ts, doc-worker.ts). The key comes after it, in a script of its
 * own ({@link WRITE_KEY_SCRIPT_PATH}) whose text no script can read: served
 * once per load the browser navigated to, against a one-time ticket in its
 * address, and only as a script, it hands the key to that setter.
 *
 * A load is given a ticket only where no other script of the page's origin
 * can reach its window before the overlay runs: an HTML page stands on an
 * origin of its own (hub artifact-pages.ts `htmlPage`); a load the page's
 * own origin started (a frame of itself, a popup, its own reload) gets none,
 * nor a top-level load but the person's own or a dashboard's; a ticketed
 * document may be framed by the dashboards alone; and a page's document,
 * like the dashboard's, is no window of an opener of another origin
 * (preview-server/serve.ts `ticketedLoad`, `framedBy`).
 *
 * The worker keeps a page's write to `state` only when the overlay's
 * witness saw the person press that control just now: a trusted event
 * inside the element that names the key, an option it presses bound to that
 * option. What names the keys a press writes: a choice's
 * `data-cawco-choice`, a named field's own `name` or `id`,
 * {@link KEEPS_ATTRIBUTE} for a value a control keeps with `cawco.set`, and
 * {@link SEND_ATTRIBUTE} on a Send.
 */

/** Where a load's write key is served, as a script, against its ticket ({@link WRITE_TICKET_PARAM}). */
export const WRITE_KEY_SCRIPT_PATH = "/__cawco/write-key.js";
/** The key script's query parameter that carries the load's one-time ticket. */
export const WRITE_TICKET_PARAM = "t";
/** The window's setter the overlay's witness stands, which the key script hands the key to. */
export const WRITE_KEY_GLOBAL = "__cawcoWriteKey";
/** The overlay tag's data (`data-keyed`) that says its key script follows it, as core `injectOverlay` names its data. */
export const KEYED_DATA = "keyed";
/** The doc socket's query parameter that carries the write key. */
export const WRITE_KEY_PARAM = "key";
/** The Send's header that carries the write key. */
export const WRITE_KEY_HEADER = "x-cawco-write-key";
/**
 * The state keys a press inside an element writes beside its choice's:
 * space-separated, for a control that keeps a value with `cawco.set` (a
 * setup's `aim`, a page's dials).
 */
export const KEEPS_ATTRIBUTE = "data-cawco-keeps";
/** A Send control: a press on it sends (`cawco.send`). ⌘/Ctrl+Enter sends from anywhere on the page. */
export const SEND_ATTRIBUTE = "data-cawco-send";

/**
 * One page's writes as a Send carries them, sealed by the worker that holds
 * the page's write key: the Yjs update in base64, `.`, and its HMAC-SHA256
 * under the key in base64url. The hub keeps a pick they carry only when the
 * seal is the key's; a page's script, which never holds the key, seals none.
 */
export const sealedWrites = (update: string, seal: string): string =>
  `${update}.${seal}`;

/**
 * A Send's writes (core `SendBody.writes`): each open page's, sealed apart,
 * one after another with a space between (no base64 holds one), as the
 * dashboard hands on what each frame holding the page gave it.
 */
export const joinedWrites = (each: readonly string[]): string => each.join(" ");

/** A Send's writes read: each page's update and its seal, null where it carries none. */
export const writesOf = (
  writes: string
): { seal: string | null; update: string }[] =>
  writes
    .split(" ")
    .filter((one) => one !== "")
    .map((one) => {
      const at = one.lastIndexOf(".");
      return at === -1
        ? { update: one, seal: null }
        : { update: one.slice(0, at), seal: one.slice(at + 1) };
    });
