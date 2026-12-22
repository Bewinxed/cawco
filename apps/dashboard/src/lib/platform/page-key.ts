/**
 * This page's key to the hub (core page-key.ts): what makes a request or a
 * socket of a paired browser the person's, where its cookie alone only reads.
 * Kept in `localStorage`, which the browser keeps for this scheme, host and
 * port alone, so every tab of the dashboard at this address holds the one
 * key and a server on another port of this host none.
 *
 * It is read from storage at each use, never kept in a variable: another tab
 * may have written it a moment ago. A browser that keeps no storage holds it
 * in memory until the page goes, and pairs again on its next load.
 */
import {
  isPageKey,
  keyedProtocols,
  newPageKey,
  PAGE_KEY_HEADER,
  PAGE_KEY_KEPT,
} from "@cawco/core/page-key";
import { hubClient } from "@cawco/hub/client";
import { hubAsk } from "./hub-read";
import { heldWhileLeaving } from "./leaving";
import { store, stored } from "./storage";

/** The key where the browser keeps no storage. */
let unkept: string | null = null;

/** This page's key; null while it has none (a hub that pairs no devices asks for none). */
export const pageKey = (): string | null => {
  const kept = stored("local", PAGE_KEY_KEPT);
  return isPageKey(kept) ? kept : unkept;
};

const keep = (key: string): void => {
  store("local", PAGE_KEY_KEPT, key);
  unkept = stored("local", PAGE_KEY_KEPT) === key ? null : key;
};

/** This page's key, made now when it has none: before the hub is asked to let this browser in, which binds it. */
export const makePageKey = (): string => {
  const held = pageKey();
  if (held !== null) {
    return held;
  }
  const made = newPageKey();
  keep(made);
  return made;
};

/** `init` with this page's key on it, for a request to the hub. */
const keyed = (init?: RequestInit): RequestInit => {
  const key = pageKey();
  if (key === null) {
    return init ?? {};
  }
  const headers = new Headers(init?.headers);
  headers.set(PAGE_KEY_HEADER, key);
  return { ...init, headers };
};

/** The hub as the claim asks it: apart from the page's one client (hub.ts), which asks through this module. */
const claim = hubClient("", (url, init) =>
  heldWhileLeaving(() => fetch(url, keyed(init)))
);

/** What every socket of the dashboard names as its subprotocols, so the hub reads this page's key off its handshake. */
export const socketProtocols = (): string[] => keyedProtocols(pageKey());

/** How long another tab's key is waited for, and how often storage is read meanwhile. Our call: a tab's own claim is one round trip. */
const OTHER_TAB_MS = 2000;
const LOOK_MS = 100;

let bringing: Promise<boolean> | null = null;

/**
 * Brings the hub this page's key with the browser's cookie alone, which it
 * takes once from a browser paired before pages had keys (`POST
 * /api/auth/page-key`): whether the page may ask again. Two tabs that load
 * together may each make one: the hub takes the first and storage may hold
 * the other, so the tab whose key was taken writes it again, and one that is
 * refused waits a moment for that. Asked once a page: a refusal stands until
 * the person lets this browser in, which loads the page again.
 */
export const bringPageKey = (): Promise<boolean> => {
  bringing ??= (async () => {
    const mine = makePageKey();
    const answer = await hubAsk(claim.api.auth["page-key"].post()).catch(
      () => null
    );
    if (answer === null) {
      bringing = null;
      return false;
    }
    if (answer.ok) {
      keep(mine);
      return true;
    }
    for (let waited = 0; waited < OTHER_TAB_MS; waited += LOOK_MS) {
      if (pageKey() !== mine) {
        return true;
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, LOOK_MS);
      });
    }
    return false;
  })();
  return bringing;
};

/**
 * A request to the hub as this page: with its key, and once more where the
 * hub answers that this browser must be let in and the key could still be
 * brought ({@link bringPageKey}): the first load after the update that gave
 * pages keys, on a route that reads no `/api/auth` of its own.
 */
export const keyedFetch = async (
  url: string,
  init?: RequestInit
): Promise<Response> => {
  const answer = await fetch(url, keyed(init));
  return answer.status === 401 &&
    answer.headers.has("x-cawco-pairing") &&
    (await bringPageKey())
    ? fetch(url, keyed(init))
    : answer;
};
