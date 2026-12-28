/**
 * An agent's request made again on the site's own address, in a tab of the
 * person's browser: where a password manager's own script, or the browser,
 * answers it as it would the site.
 */
import type { PasskeyAnswer, PasskeyRequest } from "@cawco/core/browser";
import type { PasskeyTold } from "@cawco/core/passkey-extension";
import { NEW_PASSKEY } from "./site-window";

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

/** A page's own options, as JSON, and which of the two calls takes them. */
type Asked =
  | { get: PublicKeyCredentialRequestOptionsJSON }
  | { create: PublicKeyCredentialCreationOptionsJSON };

/** The event on the page that calls its request off ({@link callOff}). */
const OVER = "cawco:over";

/**
 * Runs in the page's own world, where a password manager's hook stands, and
 * so by itself: nothing of this module is in reach.
 */
async function inPage(
  origin: string,
  over: string,
  asked: Asked
): Promise<unknown> {
  // The page is another's: the browser would refuse the site, and a password manager might not.
  if (location.origin !== origin) {
    return { failed: "site" };
  }
  const ended = new AbortController();
  const { signal } = ended;
  addEventListener(over, () => ended.abort(), { once: true });
  try {
    const credential = await ("create" in asked
      ? navigator.credentials.create({
          publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(
            asked.create
          ),
          signal,
        })
      : navigator.credentials.get({
          publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(asked.get),
          signal,
        }));
    return credential
      ? { answer: (credential as PublicKeyCredential).toJSON() }
      : { failed: "declined" };
  } catch (error) {
    const name = error instanceof Error && error.name;
    // It has one of the passkeys the site said it knows, which the site is to hear (WebAuthn §5.1.3).
    return "create" in asked && name === "InvalidStateError"
      ? { answer: { excluded: true } }
      : { failed: name === "SecurityError" ? "site" : "declined" };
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

/**
 * A credential's own parts and no more: what a site is answered with, and
 * nothing an extension of the request could carry but whether the passkey is
 * one that is kept (`credProps`).
 */
const answerOf = (came: unknown): Came => {
  const { answer, failed } = came as {
    answer?:
      | { excluded: true }
      | AuthenticationResponseJSON
      | RegistrationResponseJSON;
    failed?: "declined" | "site";
  };
  if (!answer) {
    return { failed: failed ?? "site" };
  }
  if ("excluded" in answer) {
    return { answer };
  }
  const { authenticatorAttachment, id } = answer;
  const passkey = {
    id,
    ...(authenticatorAttachment ? { authenticatorAttachment } : {}),
  };
  if ("attestationObject" in answer.response) {
    const { attestationObject, clientDataJSON, transports } = answer.response;
    const rk = answer.clientExtensionResults.credProps?.rk;
    return {
      answer: {
        ...passkey,
        ...(rk === undefined ? {} : { credProps: { rk } }),
        response: { attestationObject, clientDataJSON, transports },
      },
    };
  }
  const { authenticatorData, clientDataJSON, signature, userHandle } =
    answer.response;
  return {
    answer: {
      ...passkey,
      response: {
        authenticatorData,
        clientDataJSON,
        signature,
        ...(userHandle ? { userHandle } : {}),
      },
    },
  };
};

/** `request` as the page's own call takes it: with none of the page's extensions but the ones core `PasskeyCreation` names, since `prf` and `largeBlob` would answer with secrets. */
const askedOf = (request: PasskeyRequest): Asked => {
  if (request.type === "create") {
    const { ceremony: _ceremony, type: _type, ...create } = request;
    return { create };
  }
  const { allowCredentials, challenge, rpId, timeout, userVerification } =
    request;
  return {
    get: {
      challenge,
      ...(allowCredentials ? { allowCredentials } : {}),
      ...(rpId ? { rpId } : {}),
      ...(timeout ? { timeout } : {}),
      ...(userVerification ? { userVerification } : {}),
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
    open ||= await opens(
      tabId,
      `${origin}${path}${request.type === "create" ? NEW_PASSKEY : ""}`
    );
  }
  if (!open) {
    return { failed: "site" };
  }
  // The browser's own prompt needs its page seen, and room inside its window.
  const { windowId } = await chrome.tabs.get(tabId);
  await chrome.windows.update(windowId, { focused: true, ...PROMPT_ROOM });
  const [ran] = await chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      func: inPage,
      args: [origin, OVER, askedOf(request)],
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
