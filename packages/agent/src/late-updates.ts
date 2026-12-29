/**
 * What a Vite dev server said while a page of its was still loading, said to
 * that page again once it has loaded.
 *
 * A page fetches its modules and its sheets, runs them, and only then hears
 * its server. Vite tells an update to the sockets already open and to no
 * other (`ws.send`; vitejs/vite#21349), and its client drops one for a module
 * that hasn't run yet (`fetchUpdate`: "In a code-splitting project, it is
 * common that the hot-updating module is not loaded yet"). So a file saved as
 * a page loads it stays on that page as it was, until it is loaded again: a
 * person saves, and the frame that was just opening shows the old drawing.
 *
 * Every page of a preview comes through its listener (preview.ts), and so
 * does its socket. The listener holds a socket of its own to the server, from
 * the moment a page asks for Vite's client, which is before its modules, and
 * keeps the updates it hears. The client goes to the page with a line at its
 * end that says, once the page has loaded and gone quiet, when its load began.
 * It is then sent each update since, as the server sent it, and Vite's own
 * client applies it: a sheet swapped, a component drawn again, or the page
 * loaded once more. One the page has already is applied twice, and changes
 * nothing.
 *
 * Every time here is by the listener's clock: the page says how long after
 * its load began it asked for the client, and the listener when it was asked.
 * The two are the length of the road apart, before which no file was asked
 * for either.
 */

import { openWebSocket, type PreviewSocket } from "@cawco/preview/proxy";
import type { ServerWebSocket } from "bun";
import { z } from "zod";

/** The subprotocol of the sockets Vite sends its updates on. */
export const HMR_PROTOCOL = "vite-hmr";
/** Vite's client, under whatever base the app is served at. */
const CLIENT_PATH = /^(.*\/)@vite\/client$/u;
/** What a loaded page says up its socket, which stops here. */
const LOADED = "cawco:loaded";
/** How long a page goes with nothing more fetched before its load is over: it may fetch its modules after its own load event, one by one. Ours. */
const QUIET_MS = 300;
/** The longest a page's fetches are waited out: one that asks its server for something all day is loaded too. Ours. */
const LOAD_MOST_MS = 10_000;
/** How long the listener's own socket outlives the last page: one that loads again finds it. Ours. */
const IDLE_MS = 60_000;
/** How long what a server said is kept: past the slowest load of a page, a cold app's on a busy machine. Ours. */
const KEPT_MS = 300_000;

/** The updates a page can take late: those of modules, the page's own, and modules gone. What else a server says is for who hears it then. */
const SAID = z.object({ type: z.enum(["update", "full-reload", "prune"]) });
const WORD = z.object({
  type: z.literal("custom"),
  event: z.literal(LOADED),
  data: z.object({ began: z.number() }),
});

/** `message` read as `shape`; null for any other. */
const readAs = <T>(shape: z.ZodType<T>, message: string): T | null => {
  try {
    const read = shape.safeParse(JSON.parse(message));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
};

/** The line at the end of Vite's client, `at` when the listener was asked for it. */
const loadedLine = (at: number): string => `
;(async () => {
  if (typeof document === "undefined") return;
  const [entry] = performance.getEntriesByName(import.meta.url, "resource");
  const began = ${at} - (entry?.requestStart || performance.now());
  await new Promise((loaded) => {
    if (document.readyState === "complete") loaded();
    else addEventListener("load", loaded, { once: true });
  });
  await new Promise((quiet) => {
    let still;
    const heard = new PerformanceObserver(() => wait());
    const done = () => { heard.disconnect(); clearTimeout(still); clearTimeout(most); quiet(); };
    const most = setTimeout(done, ${LOAD_MOST_MS});
    const wait = () => { clearTimeout(still); still = setTimeout(done, ${QUIET_MS}); };
    heard.observe({ type: "resource" });
    wait();
  });
  const { createHotContext } = await import(import.meta.url);
  createHotContext("/@cawco/loaded").send?.(${JSON.stringify(LOADED)}, { began });
})();
`;

/** One preview's updates, kept for the pages that load as they come. */
export class LateUpdates {
  #heard: { at: number; full: boolean; text: string }[] = [];
  #idle: Timer | undefined;
  /** The listener's own socket to the server; none while no page of it stands. */
  #own: WebSocket | undefined;
  readonly #pages = new Map<ServerWebSocket<PreviewSocket>, number>();

  /** The base a request for Vite's client at `path` names; null for any other. */
  static baseOf(path: string): string | null {
    return CLIENT_PATH.exec(path)?.[1] ?? null;
  }

  /** A page asked for Vite's client: from now on, what the server at `url` says is kept. `host` names the server as the page's own socket does. */
  asked(url: string, host: string): void {
    this.#rest();
    if (this.#own) {
      return;
    }
    const own = openWebSocket(url, {
      protocols: [HMR_PROTOCOL],
      headers: { host },
    });
    this.#own = own;
    own.onmessage = ({ data }: MessageEvent<unknown>) => {
      const text = String(data);
      const said = readAs(SAID, text);
      if (said) {
        const at = Date.now();
        const full = said.type === "full-reload";
        this.#heard = [
          ...this.#heard.filter((one) => at - one.at < KEPT_MS),
          { at, full, text },
        ];
      }
    };
    // A server that takes no such socket, or went: the next page asks again.
    own.onclose = () => {
      if (this.#own === own) {
        this.#own = undefined;
      }
    };
    own.onerror = () => own.close();
  }

  /** Vite's client `text` as a page that asked for it at `at` runs it. */
  static client(text: string, at: number): string {
    return `${text}${loadedLine(at)}`;
  }

  opened(page: ServerWebSocket<PreviewSocket>): void {
    this.#pages.set(page, Date.now());
    this.#rest();
  }

  closed(page: ServerWebSocket<PreviewSocket>): void {
    this.#pages.delete(page);
    this.#rest();
  }

  /** Whether `message`, off `page`'s socket, is its word that it has loaded: it is sent what it missed. */
  told(page: ServerWebSocket<PreviewSocket>, message: string): boolean {
    const word = message.includes(LOADED) ? readAs(WORD, message) : null;
    if (!word) {
      return false;
    }
    const { began } = word.data;
    const since = this.#heard.filter(({ at }) => at >= began);
    // One that came with its socket open took the page away with it.
    const opened = this.#pages.get(page) ?? 0;
    const full = since.findLast((one) => one.full && one.at <= opened);
    for (const { text } of full ? [full] : since.filter((one) => !one.full)) {
      page.send(text);
    }
    return true;
  }

  close(): void {
    clearTimeout(this.#idle);
    this.#own?.close();
    this.#own = undefined;
    this.#heard = [];
  }

  /** Lets the server go once no page has stood for a while. */
  #rest(): void {
    clearTimeout(this.#idle);
    this.#idle =
      this.#pages.size > 0
        ? undefined
        : setTimeout(() => this.close(), IDLE_MS);
  }
}
