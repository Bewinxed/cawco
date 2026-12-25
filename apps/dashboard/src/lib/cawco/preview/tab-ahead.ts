/**
 * What an artifact's own tab (routes/preview/[id]) starts from its HTML,
 * before the pane's scripts are there to: the session's socket, the address
 * its page is served at, and, for a page, the frame that loads it. The pane
 * takes each once as it starts, so the page draws while the pane's code
 * still loads: started by the pane, the frame waited for all of it.
 *
 * Asked by the page itself, not read by the server that renders it: the hub
 * gives a page's address its write key only on a request that shows this
 * origin's page key (core page-key.ts), which a navigation carries none of.
 * The tab's server picks the address this browser reaches
 * (routes/preview/[id]/frame).
 */
import {
  keyedProtocols,
  PAGE_KEY_HEADER,
  PAGE_KEY_KEPT,
} from "@cawco/core/page-key";
import { framePlaceName } from "@cawco/core/page-wire";
import type { ArtifactAddress } from "@cawco/core/preview/routes";
import { commonWords } from "@cawco/core/words/common";
import { sheetWords } from "@cawco/core/words/sheet";
import type { LoneFrameHeld } from "#lib/platform/lone-frame.svelte.js";

/** What the tab's server answers of where its artifact is served: the hub's address, and the whole address of its page's frame; `src` null for any artifact but a page. */
export interface FrameAhead {
  address: ArtifactAddress;
  /** What the browser asks first, so the frame's load is its page's (core `readyUrl`); null for nothing. */
  ready: string | null;
  src: string | null;
}

/** The frame made ahead, as platform/lone-frame.svelte.ts makes one, what its page said before the pane heard it, and whether it loaded. */
interface MadeFrame extends LoneFrameHeld {
  heard: MessageEvent[];
  loaded: boolean;
  src: string;
  /** Hears it no more. */
  stop: () => void;
}

interface Ahead {
  address: Promise<ArtifactAddress | null> | null;
  /** When, ms epoch. */
  at: number;
  frame: MadeFrame | null;
  id: string;
  socket: { heard: Event[]; stop: () => void; ws: WebSocket } | null;
}

declare global {
  interface Window {
    cawcoTabAhead?: Ahead;
  }
}

/** Stands for the page's key in the subprotocols {@link start} names. */
const KEY_HERE = "KEY";
/** Stands for the part of the frame's name nobody can guess, in the name {@link start} is given. */
const OWN_HERE = "OWN";
/** How long what was started waits to be taken: half the life of the mark an address carries (hub preview-access.ts `LOAD_MARK_MS`). Our call. */
const AHEAD_MS = 30_000;
/** How long the pane's scripts have to come before the tab says they are late: some 1.6 MB of them on a first visit, 3 s on a phone's slow link. Our call. */
const SCRIPTS_MS = 10_000;
/** The line that says so ({@link guard}), by its id. */
const LATE_ID = "cawco-tab-late";

/**
 * Run in the tab's head, as its text alone: where the pane's scripts don't
 * come (one of them never answered, or gone with the update that replaced
 * it), the tab says so itself, with the page to load again; nothing else of
 * it runs, and it stood on its bones for good.
 */
const guard = (said: {
  again: string;
  id: string;
  late: string;
  lateMs: number;
}): void => {
  const line = document.createElement("div");
  line.id = said.id;
  line.setAttribute("role", "status");
  line.style.cssText =
    "position:fixed;inset:0;z-index:1;display:flex;gap:12px;align-items:center;justify-content:center;font:14px/20px system-ui,sans-serif";
  // A link: a button's press before the app has started is kept for it (app.html).
  const again = document.createElement("a");
  again.href = location.pathname + location.search;
  again.textContent = said.again;
  again.style.cssText =
    "color:inherit;text-decoration:none;border:1px solid;border-radius:8px;padding:6px 12px";
  line.append(said.late, again);
  // Out of sight until then.
  const hidden = { visibility: "hidden" };
  // CSS can't: the app's stylesheet may be what never came.
  line.animate([hidden, hidden], said.lateMs);
  document.documentElement.append(line);
};

/**
 * Run in the tab's head, as its text alone: it names nothing outside itself.
 * A tab opened behind another starts nothing, for it may be hours before it
 * is seen; and a browser that can't move a frame as it stands (`moveBefore`)
 * makes none, since moved any other way it would load again.
 */
const start = (said: {
  ask: string;
  header: string;
  id: string;
  keyHere: string;
  kept: string;
  name: string;
  ownHere: string;
  protocols: string[];
  socket: string;
  waitMs: number;
}): void => {
  if (document.hidden) {
    return;
  }
  let key: string | null = null;
  try {
    // biome-ignore lint/style/noRestrictedGlobals: run from the HTML before any module, so storage.ts isn't there to read it
    key = localStorage.getItem(said.kept);
  } catch {
    // No storage: asked as a browser with no key.
  }
  const ws = new WebSocket(
    `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${said.socket}`,
    key === null
      ? []
      : said.protocols.map((one) => one.replace(said.keyHere, key as string))
  );
  const heard: Event[] = [];
  const hear = (event: Event) => {
    heard.push(event);
  };
  const types = ["open", "message", "close"];
  for (const type of types) {
    ws.addEventListener(type, hear);
  }
  const ahead: Ahead = {
    at: Date.now(),
    id: said.id,
    frame: null,
    address: null,
    socket: {
      heard,
      ws,
      stop: () => {
        for (const type of types) {
          ws.removeEventListener(type, hear);
        }
      },
    },
  };
  window.cawcoTabAhead = ahead;
  // The frame no other window reaches (lone-frame.svelte.ts), and whether this browser keeps it so.
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  const before = window.length;
  root.append(document.createElement("iframe"));
  document.documentElement.append(host);
  const alone = window.length === before;
  host.remove();
  root.replaceChildren();
  const load = (src: string) => {
    if (!("moveBefore" in Element.prototype && ahead.address)) {
      return;
    }
    const node = document.createElement("iframe");
    const scheme = document.documentElement.classList.contains("dark")
      ? "dark"
      : "light";
    host.style.cssText = `position:fixed;inset:0;opacity:0;pointer-events:none;color-scheme:${scheme}`;
    node.style.cssText = "position:absolute;width:100%;height:100%;border:0";
    node.name = said.name.replace(
      said.ownHere,
      crypto.getRandomValues(new Uint32Array(4)).join("-")
    );
    node.src = src;
    const words: MessageEvent[] = [];
    const listen = (event: MessageEvent) => {
      if (event.source === node.contentWindow) {
        words.push(event);
      }
    };
    const loaded = () => {
      made.loaded = true;
    };
    const made: MadeFrame = {
      heard: words,
      host,
      loaded: false,
      node,
      root,
      src,
      stop: () => {
        removeEventListener("message", listen);
        node.removeEventListener("load", loaded);
      },
    };
    addEventListener("message", listen);
    node.addEventListener("load", loaded);
    // On the root: the answer may come before the parser has made the body.
    root.append(node);
    document.documentElement.append(host);
    ahead.frame = made;
    // A pane that never comes to it (its artifact is gone) leaves no page running unseen.
    setTimeout(() => {
      if (ahead.frame === made) {
        ahead.frame = null;
        made.stop();
        host.remove();
      }
    }, said.waitMs);
  };
  const readied = (ready: string | null) =>
    ready === null
      ? null
      : fetch(ready, {
          mode: "no-cors",
          credentials: "include",
          cache: "no-store",
        }).catch(() => null);
  ahead.address = fetch(said.ask, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(key === null ? {} : { [said.header]: key }),
    },
    body: JSON.stringify({ alone }),
  })
    .then((answer): Promise<FrameAhead> | null =>
      answer.ok ? answer.json() : null
    )
    .catch(() => null)
    .then(async (found) => {
      if (!found) {
        return null;
      }
      // Whoever takes the address loads there at once: the frame here, or the pane.
      await readied(found.ready);
      if (found.src) {
        load(found.src);
      }
      return found.address;
    });
};

/** The script the tab of artifact `id` carries in its head; `socket`, the path of its session's. */
export const tabAheadScript = (id: string, socket: string): string =>
  `<script>(${guard})(${JSON.stringify({
    again: commonWords.tryAgain,
    id: LATE_ID,
    late: sheetWords.late,
    lateMs: SCRIPTS_MS,
  } satisfies Parameters<typeof guard>[0])});(${start})(${JSON.stringify({
    ask: `/preview/${encodeURIComponent(id)}/frame`,
    header: PAGE_KEY_HEADER,
    id,
    keyHere: KEY_HERE,
    kept: PAGE_KEY_KEPT,
    // Its head's room comes with the pane's hello, before the page is shown.
    name: framePlaceName(
      { headed: true, bareScroll: true, headRoom: 0 },
      OWN_HERE
    ),
    ownHere: OWN_HERE,
    protocols: keyedProtocols(KEY_HERE),
    socket,
    waitMs: AHEAD_MS,
  } satisfies Parameters<typeof start>[0]).replaceAll(
    "<",
    "\\u003c"
  )})</script>`;

const aheadOf = (id: string): Ahead | undefined => {
  const ahead = window.cawcoTabAhead;
  return ahead?.id === id && Date.now() - ahead.at < AHEAD_MS
    ? ahead
    : undefined;
};

/** Where artifact `id` is served, as the head asked, until a frame is made there ({@link frameAhead}): null when it wasn't told; undefined where nothing asked. */
export const addressAhead = (
  id: string
): Promise<ArtifactAddress | null> | undefined =>
  aheadOf(id)?.address ?? undefined;

/** The socket of artifact `id`'s session the head opened, with what it has said; undefined where there is none, or it was taken. */
export const socketAhead = (
  id: string
): { heard: Event[]; ws: WebSocket } | undefined => {
  // The pane's scripts run.
  document.getElementById(LATE_ID)?.remove();
  const ahead = window.cawcoTabAhead;
  if (ahead?.id !== id || !ahead.socket) {
    return;
  }
  const { heard, stop, ws } = ahead.socket;
  stop();
  ahead.socket = null;
  return { heard, ws };
};

/** The frame the head made of artifact `id`'s page, where it is; undefined where it made none, or it was taken. The address it was told is used up either way. */
export const frameAhead = (id: string): MadeFrame | undefined => {
  const ahead = window.cawcoTabAhead;
  if (ahead?.id !== id) {
    return;
  }
  ahead.address = null;
  const made = ahead.frame ?? undefined;
  ahead.frame = null;
  made?.stop();
  return made;
};
