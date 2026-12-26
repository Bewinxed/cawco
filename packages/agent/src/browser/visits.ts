/**
 * The sites the person's own page goes through while they sign in
 * (shield.ts): every document its main frame is asked for, a redirect's hops
 * among them, and the same of each page it opens (a sign-in's popup). Those
 * are the sites a sign-in is on: the one asked for, and the identity
 * provider they passed through. What a page holds of other sites (a frame,
 * a tracker, a script) is none, nor is any other page of the browser.
 *
 * Heard on a DevTools link of its own, each new page held until its network
 * is listened to, so its first document is not missed.
 */
import { z } from "zod";
import { CdpLink } from "./cdp-takeover";

/** A page's own origin, a web address alone. */
const originOf = (url: string): string | undefined => {
  if (!URL.canParse(url)) {
    return;
  }
  const { origin, protocol } = new URL(url);
  return protocol === "http:" || protocol === "https:" ? origin : undefined;
};

const Attached = z.object({
  sessionId: z.string(),
  targetInfo: z.object({
    openerId: z.string().optional(),
    targetId: z.string(),
    url: z.string(),
  }),
});

const Requested = z.object({
  frameId: z.string().optional(),
  request: z.object({ url: z.string() }),
  type: z.string().optional(),
});

/** Every new page attached and paused before its first request. */
const NEW_PAGES = {
  autoAttach: true,
  waitForDebuggerOnStart: true,
  flatten: true,
  filter: [{ type: "page" }],
};

/** The sites page `targetId` of the Chromium at `devtools` goes through from here on, each told to `heard` by its origin; answers how it is let go. */
export const watchVisits = async (
  devtools: string,
  targetId: string,
  heard: (origin: string) => void
): Promise<() => void> => {
  const link = await CdpLink.open(devtools);
  /** The person's pages, by session: their own, and each opened by one of them. */
  const pages = new Map<string, string>();
  const visited = (url: string): void => {
    const origin = originOf(url);
    if (origin) {
      heard(origin);
    }
  };
  link.onEvent = ({ method, params, sessionId }) => {
    if (method === "Target.attachedToTarget") {
      const attached = Attached.safeParse(params).data;
      if (!attached) {
        return;
      }
      const { openerId = "", targetId: opened, url } = attached.targetInfo;
      if ([...pages.values()].includes(openerId)) {
        pages.set(attached.sessionId, opened);
        visited(url);
        link.post("Network.enable", {}, attached.sessionId);
      }
      link.post("Runtime.runIfWaitingForDebugger", {}, attached.sessionId);
      return;
    }
    const page = sessionId ? pages.get(sessionId) : undefined;
    if (method !== "Network.requestWillBeSent" || !page) {
      return;
    }
    const asked = Requested.safeParse(params).data;
    // A page's main frame is named as the page is.
    if (asked?.type === "Document" && asked.frameId === page) {
      visited(asked.request.url);
    }
  };
  try {
    const session = await link.attach(targetId);
    pages.set(session, targetId);
    await link.call("Network.enable", {}, session);
    await link.call("Target.setAutoAttach", NEW_PAGES);
    return () => link.close();
  } catch (error) {
    link.close();
    throw error;
  }
};
