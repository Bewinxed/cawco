/**
 * How a page's answers stay the person's own (the owner, 2026-12-08: "Only
 * my presses"): no script on the page writes a pick, an answer, a note or a
 * Send, whatever it patches or opens.
 *
 * The hub keeps a page's `state` only from a doc socket, and takes a Send
 * only from a request, that carries the page's write key: an HMAC of the
 * artifact's id under a key derived from the hub's secret (hub
 * artifacts/write-key.ts). The preview server puts the key on the overlay's
 * tag ({@link WRITE_KEY_ATTRIBUTE}) of a document a browser navigated to,
 * served `no-store`. The overlay runs before any script of the page's
 * (preview proxy.ts `overlayAt`): it takes the key off its tag at once and
 * hands it to the doc's worker, a realm the page cannot script, which opens
 * the socket and posts the Send itself (preview overlay witness.ts,
 * doc-worker.ts). The worker keeps a page's write to `state` only when the
 * overlay's witness saw the person press that control just now: a trusted
 * event inside the element that names the key, an option it presses bound
 * to that option.
 *
 * What names the keys a press writes: a choice's `data-cawco-choice`, a
 * named field's own `name` or `id`, {@link KEEPS_ATTRIBUTE} for a value a
 * control keeps with `cawco.set`, and {@link SEND_ATTRIBUTE} on a Send.
 */

/** The overlay tag's attribute (`data-write-key`) that carries the page's write key, as core `injectOverlay` names its data. */
export const WRITE_KEY_DATA = "write-key";
/** The overlay tag's attribute itself. */
export const WRITE_KEY_ATTRIBUTE = `data-${WRITE_KEY_DATA}`;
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
