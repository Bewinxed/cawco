/**
 * The extension's frame in a CawCo dashboard (core passkey-extension.ts), and
 * the one place a passkey here is asked for from: it takes the page's request,
 * opens the window that asks the person, goes on to the site once they said
 * yes, and hands the page the answer.
 *
 * `ancestorOrigins` is who holds the frame, as the browser says it. Until a
 * CawCo is connected, the one that asks is named to the person, who says
 * whether it is theirs; from then on no other page gets a window.
 */
import type { PasskeyCreation, PasskeySignIn } from "@cawco/core/browser";
import type {
  PasskeyAsk,
  PasskeyConnected,
  PasskeyTold,
} from "@cawco/core/passkey-extension";
import { z } from "zod";
import { askOnSite, type Came, callOff } from "../../lib/ask-site";
import { connect, connectedTo } from "../../lib/connected";
import { pageOf, type Yes } from "../../lib/question";
import { keepWindow, openNow, readySite } from "../../lib/site-window";

/** The window's size as it opens: room for the browser's own question about the site, which stands inside it and is cut off at its edge (Brave 159 on Wayland cut it at 176). */
const WINDOW = { width: 440, height: 256 };

/** Where a password manager keeps the vault itself, opened in a browser: never a site to ask for an agent on. */
const VAULTS = [
  "1password.ca",
  "1password.com",
  "1password.eu",
  "bitwarden.com",
  "bitwarden.eu",
];

const Need = z.enum(["required", "preferred", "discouraged"]);

/** A page's request for a passkey the person has. */
const SignIn: z.ZodType<PasskeySignIn> = z.object({
  allowCredentials: z
    .array(z.object({ id: z.string(), type: z.string() }))
    .optional(),
  ceremony: z.string(),
  challenge: z.string(),
  rpId: z.string().optional(),
  timeout: z.number().optional(),
  type: z.literal("get").optional(),
  userVerification: Need.optional(),
});

/** A page's request for a new one: what this names is all that reaches the site. */
const Creation: z.ZodType<PasskeyCreation> = z.object({
  attestation: z.enum(["none", "indirect", "direct", "enterprise"]).optional(),
  authenticatorSelection: z
    .object({
      authenticatorAttachment: z
        .enum(["platform", "cross-platform"])
        .optional(),
      residentKey: Need.optional(),
      userVerification: Need.optional(),
    })
    .optional(),
  ceremony: z.string(),
  challenge: z.string(),
  excludeCredentials: z
    .array(
      z.object({
        id: z.string(),
        transports: z.array(z.string()).optional(),
        type: z.string(),
      })
    )
    .optional(),
  extensions: z.object({
    appidExclude: z.string().optional(),
    credentialProtectionPolicy: z.string().optional(),
    credProps: z.boolean().optional(),
    enforceCredentialProtectionPolicy: z.boolean().optional(),
    minPinLength: z.boolean().optional(),
  }),
  pubKeyCredParams: z.array(
    z.object({ alg: z.number(), type: z.literal("public-key") })
  ),
  rp: z.object({ id: z.string(), name: z.string() }),
  timeout: z.number().optional(),
  type: z.literal("create"),
  user: z.object({
    displayName: z.string(),
    id: z.string(),
    name: z.string(),
  }),
});

/** What the page says, read before anything is done with it: until a CawCo is connected it may be any page. */
const Ask: z.ZodType<PasskeyAsk> = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("cawco:passkey_request"),
    addresses: z.array(z.string()),
    asker: z.string().optional(),
    origin: z.url(),
    request: z.union([Creation, SignIn]),
  }),
  z.object({ type: z.literal("cawco:passkey_over"), ceremony: z.string() }),
]);

type Request = Extract<PasskeyAsk, { type: "cawco:passkey_request" }>;

const [from = "", ...above] = location.ancestorOrigins;

/** An address nobody on the network can pose as. */
const isSafe = (address: string): boolean => {
  const { hostname, protocol } = new URL(address);
  return (
    protocol === "https:" ||
    hostname === "localhost" ||
    hostname === "127.0.0.1"
  );
};

const tell = (told: PasskeyTold): void => parent.postMessage(told, from);

/** The request under way in this frame, from the press to its end. */
interface Underway {
  ceremony: string;
  /** Settled as the request ends elsewhere. */
  over: PromiseWithResolvers<void>;
  /** Its window, once open. */
  windowId?: number;
}
let current: Underway | undefined;

const standingOf = async (): Promise<PasskeyConnected> => {
  const connected = await connectedTo();
  if (connected.length === 0) {
    return "nowhere";
  }
  return connected.includes(from) ? "here" : "elsewhere";
};

/** A window over the middle of the dashboard's. */
const openWindow = async (url: string) => {
  const {
    height = 0,
    left = 0,
    top = 0,
    width = 0,
  } = await chrome.windows.getCurrent();
  const opened = await chrome.windows.create({
    ...WINDOW,
    url,
    type: "popup",
    focused: true,
    left: Math.round(left + (width - WINDOW.width) / 2),
    top: Math.round(top + (height - WINDOW.height) / 3),
  });
  const tabId = opened?.tabs?.[0]?.id;
  if (opened?.id === undefined || tabId === undefined) {
    throw new Error("The browser opened no window.");
  }
  await keepWindow(opened.id);
  return { tabId, windowId: opened.id };
};

/** The person's yes in window `windowId`, or its close, which is a no. */
const saidIn = (
  ceremony: string,
  windowId: number
): { closed: Promise<void>; yes: Promise<Yes> } => {
  const closed = Promise.withResolvers<void>();
  const yes = Promise.withResolvers<Yes>();
  chrome.windows.onRemoved.addListener((id) => {
    if (id === windowId) {
      closed.resolve();
    }
  });
  // Closed before it was listened for.
  chrome.windows.get(windowId).catch(() => closed.resolve());
  chrome.runtime.onMessage.addListener((said: Yes) => {
    if (said.type === "yes" && said.ceremony === ceremony) {
      yes.resolve(said);
    }
  });
  return { closed: closed.promise, yes: yes.promise };
};

/** They said no, by a button or by closing the window, or it no longer matters. */
const DECLINED: Came = { failed: "declined" };

const askPerson = async (
  { addresses, asker, origin, request }: Request,
  first: boolean,
  under: Underway
): Promise<Came> => {
  const { ceremony } = request;
  const { tabId, windowId } = await openWindow(
    pageOf({
      address: from,
      asker,
      ceremony,
      creates: request.type === "create",
      first,
      origin,
    })
  );
  under.windowId = windowId;
  const { closed, yes } = saidIn(ceremony, windowId);
  const asked = async (): Promise<Came> => {
    const { granted } = await yes;
    // Where else this CawCo is reached, told by one the person said yes to.
    await connect([
      from,
      ...addresses.filter((one) => one.startsWith("https://")),
    ]);
    if (!granted) {
      return DECLINED;
    }
    await readySite(tabId, origin);
    return await askOnSite(tabId, origin, request);
  };
  const came = await Promise.race([
    asked(),
    closed.then(() => DECLINED),
    under.over.promise.then(() => callOff(tabId)).then(() => DECLINED),
  ]);
  // Gone already where the person closed it.
  await chrome.windows.remove(windowId).catch(() => undefined);
  return came;
};

const isVault = ({ hostname }: URL): boolean =>
  VAULTS.some((vault) => hostname === vault || hostname.endsWith(`.${vault}`));

/** The window that is open now brought forward; false when none is. */
const showOpen = async (): Promise<boolean> => {
  const open = await openNow();
  return (
    open !== undefined &&
    (await chrome.windows.update(open, { focused: true }).then(
      () => true,
      // Closed as it was asked.
      () => false
    ))
  );
};

/** What request `asked` comes to: at once where the site is one never asked on, or another dashboard's request has the window. */
const cameOf = async (asked: Request, under: Underway): Promise<Came> => {
  const site = new URL(asked.origin);
  if (site.protocol !== "https:" || isVault(site)) {
    return { failed: "site" };
  }
  if (await showOpen()) {
    return DECLINED;
  }
  const first = (await connectedTo()).length === 0;
  return await askPerson({ ...asked, origin: site.origin }, first, under);
};

const onRequest = async (asked: Request): Promise<void> => {
  const { ceremony } = asked.request;
  if (current) {
    // Asked again: its window is brought forward, and nothing starts twice.
    await showOpen();
    return;
  }
  const under: Underway = { ceremony, over: Promise.withResolvers() };
  current = under;
  // However it ends, the next press starts afresh.
  try {
    if ((await standingOf()) === "elsewhere") {
      // Connected to another since this frame opened: said again, and nothing of the request answered.
      tell({ type: "cawco:passkey_ready", connected: "elsewhere" });
      return;
    }
    const came = await cameOf(asked, under).catch((error: unknown): Came => {
      console.error(error);
      return { failed: "site" };
    });
    tell({ type: "cawco:passkey_answer", ceremony, ...came });
  } finally {
    current = undefined;
  }
};

const onOver = (ceremony: string): void => {
  if (current?.ceremony === ceremony) {
    current.over.resolve();
  } else {
    tell({ type: "cawco:passkey_answer", ceremony, ...DECLINED });
  }
};

// The dashboard itself, never one inside another page.
if (above.length === 0 && isSafe(from)) {
  addEventListener("message", ({ data, origin, source }: MessageEvent) => {
    if (source !== parent || origin !== from) {
      return;
    }
    const asked = Ask.safeParse(data).data;
    if (asked?.type === "cawco:passkey_request") {
      onRequest(asked);
    } else if (asked) {
      onOver(asked.ceremony);
    }
  });
  // The dashboard went, and its window with it.
  addEventListener("pagehide", () => {
    if (current?.windowId !== undefined) {
      chrome.windows.remove(current.windowId);
    }
  });
  tell({ type: "cawco:passkey_ready", connected: await standingOf() });
}
