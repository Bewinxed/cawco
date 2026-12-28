/**
 * The extension's one window, open for the length of one request: what it is
 * given to stand on the site, and how it all goes with it, whatever closed it
 * (entrypoints/background).
 */
import { accessTo } from "./question";

/** The window's session rules, by id. */
const RULES = [1, 2, 3];
const COVER = "cover";
const KEY = "window";

/** The answer's headers that would send the window elsewhere, keep something of it, stop a passkey, or cut it off. */
const NOT_TAKEN = [
  "clear-site-data",
  "content-disposition",
  "cross-origin-opener-policy",
  "link",
  "location",
  "permissions-policy",
  "refresh",
  "set-cookie",
];

/** Nothing of the page runs or loads: its own styles and scripts included. The cover's face and mark come with it. */
export const NOTHING_RUNS =
  "default-src 'none'; font-src data:; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

/**
 * What tab `tabId` may do on `host`: open its pages without the person's
 * cookies, and get HTML whatever the site sent, since a password manager
 * answers on nothing else, with none of it running or loading. Every other
 * site, and everything a page would load, is blocked.
 */
const rulesFor = (
  tabId: number,
  host: string
): chrome.declarativeNetRequest.Rule[] => [
  {
    id: 1,
    priority: 2,
    condition: {
      tabIds: [tabId],
      resourceTypes: ["main_frame"],
      requestDomains: [host],
    },
    action: {
      type: "modifyHeaders",
      requestHeaders: ["authorization", "cookie"].map((header) => ({
        header,
        operation: "remove",
      })),
      responseHeaders: [
        ...NOT_TAKEN.map((header) => ({
          header,
          operation: "remove" as const,
        })),
        {
          header: "content-type",
          operation: "set",
          value: "text/html; charset=utf-8",
        },
        {
          header: "content-security-policy",
          operation: "set",
          value: NOTHING_RUNS,
        },
      ],
    },
  },
  {
    id: 2,
    priority: 3,
    condition: { tabIds: [tabId], excludedResourceTypes: ["main_frame"] },
    action: { type: "block" },
  },
  {
    id: 3,
    priority: 1,
    condition: {
      tabIds: [tabId],
      resourceTypes: ["main_frame"],
      excludedRequestDomains: [host],
    },
    action: { type: "block" },
  },
];

/** The end of the address a site is opened at for a new passkey: the cover on its page words itself by it. A browser sends no site this part. */
export const NEW_PASSKEY = "#cawco-new-passkey";

/** Window `windowId` is the one open now. */
export const keepWindow = (windowId: number): Promise<void> =>
  chrome.storage.session.set({ [KEY]: windowId });

/** The window open now, whichever dashboard's request it is for. */
export const openNow = async (): Promise<number | undefined> => {
  const { [KEY]: windowId } = await chrome.storage.session.get(KEY);
  return typeof windowId === "number" ? windowId : undefined;
};

/** Readies the open window's one tab, `tabId`, to stand on `origin`. */
export const readySite = async (
  tabId: number,
  origin: string
): Promise<void> => {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: RULES,
    addRules: rulesFor(tabId, new URL(origin).hostname),
  });
  await chrome.scripting.registerContentScripts([
    {
      id: COVER,
      matches: [accessTo(origin)],
      js: ["content-scripts/cover.js"],
      css: ["content-scripts/cover.css"],
      runAt: "document_start",
      persistAcrossSessions: false,
    },
  ]);
};

/** The window is gone: every site's access given back, and its rules and cover with it. */
export const leaveSites = async (): Promise<void> => {
  await chrome.storage.session.remove(KEY);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: RULES,
  });
  const covers = await chrome.scripting.getRegisteredContentScripts({
    ids: [COVER],
  });
  if (covers.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: [COVER] });
  }
  const { origins = [] } = await chrome.permissions.getAll();
  if (origins.length > 0) {
    await chrome.permissions.remove({ origins });
  }
};
