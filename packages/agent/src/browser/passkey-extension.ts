/**
 * CawCo's WebAuthn proxy extension (browser/passkey-extension/) in a
 * browser's Chromium, on either host: added while the Chromium runs, over
 * its DevTools, and its service worker started when it has stopped. What it
 * hears is the passkey bridge's (passkey-bridge.ts).
 *
 * `Extensions.loadUnpacked` is the one way that works in every Chromium the
 * hosts run. A client on `--remote-debugging-port` may call it since
 * {@link LOADS_SINCE} (chrome/browser/devtools/chrome_devtools_session.cc;
 * before, it wanted `--remote-debugging-pipe` and
 * `--enable-unsafe-extension-debugging`). `--load-extension` loads nothing in
 * Google Chrome, which a machine with no container runtime most often has
 * (159, with `DisableLoadExtensionCommandLineSwitch` turned off too).
 *
 * Chromium keeps an extension loaded so until it ends, so each new Chromium
 * is given it as the daemon first reaches it (browsers.ts `readyPasskeys`),
 * before an agent can press a site's sign-in button. It is never loaded over
 * itself: that unloads it first, which aborts every request that waits
 * (web_authentication_proxy_service.cc `OnExtensionUnloaded`).
 */
import { Effect, Schema } from "effect";
import { z } from "zod";
import { fromPromise } from "../rejected";
import { CdpRefused } from "./cdp-calls";
import { CdpLink } from "./cdp-takeover";

/** The extension's id, which its manifest's key gives it. */
const EXTENSION_ID = "ggmghgopcefkanlpdhbbjogokighkbgc";

/** The extension's service worker. */
export const PASSKEY_WORKER_URL = `chrome-extension://${EXTENSION_ID}/background.js`;

/** The first Chromium whose DevTools port takes `Extensions.loadUnpacked`. */
const LOADS_SINCE = 149;

/** How long `Extensions.loadUnpacked` has to read the extension and install it. */
const LOAD_MS = 10_000;

/** This Chromium can't hand its pages' passkey requests on. */
export class NoPasskeys extends Schema.TaggedError<NoPasskeys>()("NoPasskeys", {
  fault: Schema.Literals(["failed", "old"]),
  message: Schema.String,
}) {}

/** `Extensions.getExtensions`' answer. */
const Installed = z.object({
  extensions: z.array(z.object({ enabled: z.boolean(), id: z.string() })),
});

/** `Extensions.loadUnpacked`'s answer. */
const Loaded = z.object({ id: z.string() });

/** `Browser.getVersion`'s product: `Chrome/159.0.8154.112`. */
const Version = z.object({ product: z.string() });
const MAJOR = /\/(\d+)\./u;

/** Chromium refused the extension: why, and whether its age is. */
const refused = Effect.fnUntraced(function* (link: CdpLink, error: CdpRefused) {
  const { product } = Version.parse(yield* link.request("Browser.getVersion"));
  const old = Number(MAJOR.exec(product)?.[1]) < LOADS_SINCE;
  return yield* new NoPasskeys({
    fault: old ? "old" : "failed",
    message: `${product} did not take the passkey extension (${error.message})${old ? `: one from ${LOADS_SINCE} on does` : ""}`,
  });
});

/**
 * The extension added to the Chromium whose DevTools answer at `devtools`,
 * unless it has it. `path` answers where its files are, as that Chromium
 * reads them. In an isolated context (`Target.createBrowserContext`, an
 * agent's own) Chromium counts pages as incognito, whose requests an
 * extension hears only where it is allowed in incognito.
 */
export const addPasskeyExtension = (
  devtools: string,
  path: () => Promise<string>
) =>
  Effect.acquireUseRelease(
    CdpLink.opened(devtools),
    Effect.fnUntraced(
      function* (link: CdpLink) {
        const { extensions } = Installed.parse(
          yield* link.request("Extensions.getExtensions")
        );
        if (extensions.some((one) => one.enabled && one.id === EXTENSION_ID)) {
          return;
        }
        const from = yield* fromPromise(path);
        const { id } = Loaded.parse(
          yield* link.request(
            "Extensions.loadUnpacked",
            { path: from, enableInIncognito: true },
            undefined,
            LOAD_MS
          )
        );
        if (id !== EXTENSION_ID) {
          return yield* new NoPasskeys({
            fault: "failed",
            message: `${from} was loaded as ${id}, not ${EXTENSION_ID}: its manifest's key changed`,
          });
        }
      },
      (added, link) =>
        added.pipe(
          Effect.catchIf(
            (error) => error instanceof CdpRefused,
            (error) => refused(link, error)
          )
        )
    ),
    (link) => Effect.sync(() => link.close())
  );

/**
 * Starts the extension's worker, which Chromium stops after 30 s with
 * nothing to do; what waits in the extension's storage stays.
 * `ServiceWorker.startWorker` is a page's alone, of the browser's own
 * context: a hidden one is opened for it, which no window or tab strip shows
 * and which goes with the call.
 */
export const startPasskeyWorker = Effect.fnUntraced(function* (link: CdpLink) {
  const { targetId } = yield* link.request("Target.createTarget", {
    url: "about:blank",
    hidden: true,
  });
  yield* Effect.gen(function* () {
    const { sessionId } = yield* link.request("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    yield* link.request("ServiceWorker.enable", {}, String(sessionId));
    yield* link.request(
      "ServiceWorker.startWorker",
      { scopeURL: new URL("/", PASSKEY_WORKER_URL).href },
      String(sessionId)
    );
  }).pipe(
    Effect.ensuring(
      Effect.ignore(link.request("Target.closeTarget", { targetId }))
    )
  );
});
