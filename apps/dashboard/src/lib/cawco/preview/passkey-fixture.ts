/** What the passkey card's stories stand on: one site's code, and a hub that answers for its icon. */
import type { InstanceRow } from "@cawco/core/protocol";
import { HttpResponse, http } from "msw";
import { standHub } from "../hub/hub-fixture";
import type { ProjectRow } from "../projects";
import type { HereOffer } from "./passkey-here.svelte";

export const key = "project:passkey-story" as const;

/** Google's icon, as the hub's `/api/favicon` answers it. */
const GOOGLE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#4285f4" d="M45.1 24.5c0-1.6-.1-3.100-.4-4.500H24v8.500h11.800c-.5 2.800-2.100 5.100-4.400 6.700v5.500h7.100c4.200-3.800 6.600-9.500 6.600-16.200z"/><path fill="#34a853" d="M24 46c5.900 0 10.900-2 14.500-5.300l-7.100-5.500c-2 1.300-4.500 2.100-7.400 2.100-5.700 0-10.500-3.800-12.300-9H4.300v5.700C7.900 41.100 15.400 46 24 46z"/><path fill="#fbbc05" d="M11.700 28.200c-.4-1.300-.7-2.700-.7-4.200s.3-2.900.7-4.200v-5.700H4.300A22 22 0 0 0 2 24c0 3.500.9 6.900 2.300 9.900z"/><path fill="#ea4335" d="M24 10.800c3.200 0 6.100 1.100 8.400 3.300l6.300-6.300C34.900 4.200 29.900 2 24 2 15.400 2 7.900 6.900 4.300 14.100l7.400 5.700c1.800-5.200 6.600-9 12.300-9z"/></svg>';

/** The hub's `/api/favicon`: Google's icon, and none for any other site. */
export const googleIcon = http.get("*/api/favicon", ({ request }) =>
  (new URL(request.url).searchParams.get("host") ?? "").endsWith("google.com")
    ? new HttpResponse(GOOGLE, { headers: { "content-type": "image/svg+xml" } })
    : new HttpResponse(null, { status: 404 })
);

const ASKER = "7c1e4f20-5b8d-4a36-9e12-3f6d0b9a8c57";

/** The hub reached, answering for the site's icon, and the asking session on its board. */
export const stand = async (): Promise<void> => {
  await standHub({
    http: [googleIcon],
  });
  const { adoptInstances } = await import("../client.svelte");
  const { keepProjects, projectsLeave } =
    await import("../stores/projects.svelte");
  keepProjects(
    [{ id: "harbourline", name: "Harbourline" }] as unknown as ProjectRow[],
    projectsLeave()
  );
  adoptInstances([
    {
      id: ASKER,
      cwd: "/home/you/harbourline",
      harness: "claude",
      kind: "mainline",
      launchDir: "known",
      machineId: "build-box",
      projectId: "harbourline",
      sessionId: null,
      status: "running",
      title: "Set up the booking calendar",
      updatedAt: Date.now(),
    } as unknown as InstanceRow,
  ]);
};

/** What the card draws of this computer's passkeys, at rest. */
export const here: HereOffer = {
  press: () => {
    /* The extension's windows have stories of their own (passkey-window). */
  },
  step: "ready",
};

export const frame = {
  kind: "passkey_qr",
  key,
  machineId: "nixbox",
  raisedAt: Date.now(),
  rpOrigin: "https://accounts.google.com",
  asked: {
    instanceId: ASKER,
    site: "Google",
    reason:
      "Sign in so I can connect the bookings you asked for to your calendar.",
  },
  fidoUri:
    "FIDO:/0987654321098765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765",
} as const;
