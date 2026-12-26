/**
 * The sign-ins a person shared from their agents' browsers, as the hub lists
 * them (core `KeptSignIn`), for the states of Settings › Browsers; and the
 * hub that lists them: it takes one back as the real one does, a machine
 * that is away left named.
 */
import type { KeptSignIn } from "@cawco/core/browser";
import { DAY_MS, HOUR_MS } from "@cawco/core/time";
import { http } from "msw";

const ago = (ms: number): number => Date.now() - ms;

const asker = (title: string): KeptSignIn["asker"] => ({
  instanceId: `chat-${title.length}`,
  title,
});

export const GOOGLE: KeptSignIn = {
  id: "ask_google",
  asker: asker("Connect the bookings to the calendar"),
  projectId: "outpost",
  share: "everyone",
  since: ago(19 * DAY_MS),
  site: "Google",
  sites: ["google.com"],
};

/** Signed in through an identity provider: both sites are named. */
export const LINEAR: KeptSignIn = {
  id: "ask_linear",
  asker: asker("Triage the week's reports"),
  projectId: "cockpit",
  share: "everyone",
  since: ago(6 * DAY_MS),
  site: "Linear",
  sites: ["linear.app", "okta.com"],
};

export const PORKBUN: KeptSignIn = {
  id: "ask_porkbun",
  asker: asker("Move outpost.example.com to Cloudflare"),
  projectId: "outpost",
  share: "agent",
  since: ago(5 * HOUR_MS),
  site: "Porkbun, the domain registrar",
  sites: ["porkbun.com"],
};

export const CHAMBER: KeptSignIn = {
  id: "ask_chamber",
  asker: asker(
    "Renew the certificates of origin for the November and December shipments to Hamburg and Rotterdam"
  ),
  projectId: null,
  share: "agent",
  since: ago(2 * DAY_MS),
  site: "The Chamber of Commerce and Industry's e-Services portal for certificates of origin",
  sites: ["eservices-chamber.example", "national-identity.example"],
};

/** Taken back, its copy left on machines that are not connected. */
export const GITHUB_LEFT: KeptSignIn = {
  id: "ask_github",
  asker: asker("Publish the 0.1.18 release"),
  left: [{ away: true, machineName: "nixbox" }],
  projectId: "cockpit",
  share: "everyone",
  since: ago(41 * DAY_MS),
  site: "GitHub",
  sites: ["github.com"],
};

/** Taken back, and a connected machine could not delete it yet. */
export const NOTION_LEFT: KeptSignIn = {
  id: "ask_notion",
  asker: asker("Move the handbook into the repository"),
  left: [{ away: false, machineName: "build-box" }],
  projectId: "outpost",
  share: "everyone",
  since: ago(12 * DAY_MS),
  site: "Notion",
  sites: ["notion.so", "google.com"],
};

/** The hub's list on this page, `signIns` whole. */
export const holdSignIns = async (
  signIns: readonly KeptSignIn[]
): Promise<void> => {
  const store = await import("#lib/cawco/stores/browsers.svelte.js");
  store.takeKeptSignIns({ kind: "kept_sign_ins", signIns: [...signIns] });
};

/** The hub's answer to Take back: the one named gone from the list, once its copies are. */
export const takingBack = http.post(
  "*/api/browser-sign-ins/:id/take-back",
  async ({ params }) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    const store = await import("#lib/cawco/stores/browsers.svelte.js");
    await holdSignIns(
      (store.browsersStore.keptSignIns ?? []).filter(
        (one) => one.id !== params.id
      )
    );
    return Response.json({ ok: true });
  }
);
