/**
 * An agent's request made again on the site's own address, in a tab of the
 * person's browser: where a password manager's own script, or the browser,
 * answers it as it would the site.
 */
import type { PasskeyAnswer, PasskeyRequest } from "@cawco/core/browser";
import type { PasskeyTold } from "@cawco/core/passkey-extension";

/** What a request made on a site came to. */
export type Came =
  | { answer: PasskeyAnswer }
  | Pick<Extract<PasskeyTold, { failed: unknown }>, "failed">;

/**
 * Where the site is opened: a page nearly every site has and nobody is sent
 * on from, else its front page. An empty answer (Microsoft's sign-in has no
 * robots.txt) leaves the browser's own error page, where nothing can run.
 */
const PATHS = ["/robots.txt", "/"];

/** The window's size once the browser may ask in it for a device's passkey or a security key: Brave 159's prompt is 448 by 300, and cut off at a smaller window's edge. */
const PROMPT_ROOM = { width: 480, height: 400 };

/** The event on the page that calls its request off ({@link callOff}). */
const OVER = "cawco:over";

/**
 * Runs in the page's own world, where a password manager's hook stands, and
 * so by itself: nothing of this module is in reach.
 */
async function inPage(
  origin: string,
  over: string,
  options: PublicKeyCredentialRequestOptionsJSON
): Promise<unknown> {
  // The page is another's: the browser would refuse the site, and a password manager might not.
  if (location.origin !== origin) {
    return { failed: "site" };
  }
  const ended = new AbortController();
  addEventListener(over, () => ended.abort(), { once: true });
  try {
    const credential = await navigator.credentials.get({
      publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
      signal: ended.signal,
    });
    return credential
      ? { answer: (credential as PublicKeyCredential).toJSON() }
      : { failed: "declined" };
  } catch (error) {
    return {
      failed:
        error instanceof Error && error.name === "SecurityError"
          ? "site"
          : "declined",
    };
  }
}

/** Tab `tabId` taken to `url`; whether a page of the site's stands there. */
const opens = async (tabId: number, url: string): Promise<boolean> => {
  const { promise: loaded, resolve } = Promise.withResolvers<void>();
  const onUpdated = (
    id: number,
    { status }: chrome.tabs.OnUpdatedInfo,
    tab: chrome.tabs.Tab
  ) => {
    if (id === tabId && status === "complete" && tab.url === url) {
      resolve();
    }
  };
  chrome.tabs.onUpdated.addListener(onUpdated);
  await chrome.tabs.update(tabId, { url });
  await loaded;
  chrome.tabs.onUpdated.removeListener(onUpdated);
  return await chrome.scripting
    .executeScript({ target: { tabId }, func: () => true })
    .then(
      () => true,
      () => false
    );
};

/** A credential's four parts and no more: what a site is answered with, and nothing an extension of the request could carry. */
const answerOf = (came: unknown): Came => {
  const { answer, failed } = came as {
    answer?: PasskeyAnswer;
    failed?: "declined" | "site";
  };
  if (!answer) {
    return { failed: failed ?? "site" };
  }
  const { authenticatorData, clientDataJSON, signature, userHandle } =
    answer.response;
  const attachment = answer.authenticatorAttachment;
  return {
    answer: {
      id: answer.id,
      ...(attachment ? { authenticatorAttachment: attachment } : {}),
      response: {
        authenticatorData,
        clientDataJSON,
        signature,
        ...(userHandle ? { userHandle } : {}),
      },
    },
  };
};

/** Makes `request` on `origin` in tab `tabId`, readied for it (site-window.ts). */
export const askOnSite = async (
  tabId: number,
  origin: string,
  request: PasskeyRequest
): Promise<Came> => {
  let open = false;
  for (const path of PATHS) {
    open ||= await opens(tabId, `${origin}${path}`);
  }
  if (!open) {
    return { failed: "site" };
  }
  // The browser's own prompt needs its page seen, and room inside its window.
  const { windowId } = await chrome.tabs.get(tabId);
  await chrome.windows.update(windowId, { focused: true, ...PROMPT_ROOM });
  // Its own fields by name: a page's extensions (`prf`, `largeBlob`) would answer with secrets.
  const { allowCredentials, challenge, rpId, timeout, userVerification } =
    request;
  const options: PublicKeyCredentialRequestOptionsJSON = {
    challenge,
    ...(allowCredentials ? { allowCredentials } : {}),
    ...(rpId ? { rpId } : {}),
    ...(timeout ? { timeout } : {}),
    ...(userVerification ? { userVerification } : {}),
  };
  const [ran] = await chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      func: inPage,
      args: [origin, OVER, options],
    })
    // The page went as it was asked: nothing on it can leave it, so its window closed.
    .catch(() => []);
  return answerOf(ran?.result ?? { failed: "declined" });
};

/** The request ended elsewhere: the one tab `tabId` made is called off, so a password manager closes its own window. */
export const callOff = (tabId: number): Promise<unknown> =>
  chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      func: (over: string) => dispatchEvent(new Event(over)),
      args: [OVER],
    })
    // It stands on no site yet.
    .catch(() => undefined);
