/**
 * The sign-ins a person shared from their agents' browsers, as the hub lists
 * them (core `KeptSignIn`), for the states of Settings › Browsers; and the
 * hub that lists them: it takes one back as the real one does, a machine
 * that is away left named.
 */
import type { KeptSignIn } from "@cawco/core/browser";
import { DAY_MS, HOUR_MS } from "@cawco/core/time";
import { http } from "msw";
import type { ProjectRow } from "../projects";

const ago = (ms: number): number => Date.now() - ms;

const asker = (title: string): KeptSignIn["asker"] => ({
  instanceId: `chat-${title.length}`,
  title,
});

export const GOOGLE: KeptSignIn = {
  id: "ask_google",
  asker: asker("Connect the bookings to the calendar"),
  machineName: null,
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
  machineName: null,
  projectId: "cockpit",
  share: "everyone",
  since: ago(6 * DAY_MS),
  site: "Linear",
  sites: ["linear.app", "okta.com"],
};

/** Of the project whose agent asked, as a sign-in is unless the person picks otherwise. */
export const STRIPE: KeptSignIn = {
  id: "ask_stripe",
  asker: asker("Refund the duplicate orders"),
  machineName: "build-box",
  projectId: "harbourline",
  share: "project",
  since: ago(3 * DAY_MS),
  site: "Stripe",
  sites: ["stripe.com"],
};

export const PORKBUN: KeptSignIn = {
  id: "ask_porkbun",
  asker: asker("Move outpost.example.com to Cloudflare"),
  machineName: "build-box",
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
  machineName: "build-box",
  projectId: null,
  share: "agent",
  since: ago(2 * DAY_MS),
  site: "The Chamber of Commerce and Industry's e-Services portal for certificates of origin",
  sites: ["eservices-chamber.example", "national-identity.example"],
};

/** Signed out of while a machine was offline. */
export const GITHUB_LEFT: KeptSignIn = {
  id: "ask_github",
  asker: asker("Publish the 0.1.18 release"),
  left: [{ away: true, machineName: "nixbox" }],
  machineName: null,
  projectId: "cockpit",
  share: "everyone",
  since: ago(41 * DAY_MS),
  site: "GitHub",
  sites: ["github.com"],
};

/** Signed out of, and a connected machine could not do it yet. */
export const NOTION_LEFT: KeptSignIn = {
  id: "ask_notion",
  asker: asker("Move the handbook into the repository"),
  left: [{ away: false, machineName: "build-box" }],
  machineName: null,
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
  const { keepProjects, projectsLeave } =
    await import("#lib/cawco/stores/projects.svelte.js");
  keepProjects(
    [{ id: "harbourline", name: "Harbourline" }] as unknown as ProjectRow[],
    projectsLeave()
  );
  const store = await import("#lib/cawco/stores/browsers.svelte.js");
  store.takeKeptSignIns({ kind: "kept_sign_ins", signIns: [...signIns] });
};

/** The hub's answer to Sign out: the one named gone from the list, once its copies are. */
export const signingOut = http.post(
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
