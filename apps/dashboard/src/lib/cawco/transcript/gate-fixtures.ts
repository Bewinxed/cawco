/**
 * Permissions a session waits on, as the hub presents them (core
 * presentPermission), long enough that each once covered the conversation:
 * an edit of a whole function, a command of many lines with a standing
 * grant offered beside it, a plan, and a browser the agent needs the person
 * in. PermissionRoom.stories.ts draws them on the real composer.
 */
import type { BrowserAskFrame } from "@cawco/core/act-asks";
import { presentPermission } from "@cawco/core/permission-presentation";
import type { PendingPermission } from "../stores/sessions.svelte";
import { ASKED_FROM } from "./prompt-ask-fixture";

const gate = (
  toolName: string,
  input: Record<string, unknown>,
  more: Partial<PendingPermission> = {}
): PendingPermission => ({
  heard: 0,
  input,
  instanceId: "s-gate",
  presentation: presentPermission(toolName, input, ASKED_FROM),
  requestId: `r-${toolName}`,
  toolName,
  ...more,
});

const BEFORE = `export function placeSession(input: PlaceInput): Placement {
  const { accounts, machines, routing } = input;
  const open = accounts.filter((account) => account.signedIn);
  if (open.length === 0) {
    throw new Error("No account is signed in.");
  }
  const [first] = open;
  return { account: first.id, machine: machines[0].id };
}
`;

const AFTER = `export function placeSession(input: PlaceInput): Placement {
  const { accounts, machines, routing } = input;
  const open = accounts.filter(
    (account) => account.signedIn && !account.benched
  );
  if (open.length === 0) {
    throw new NoAccountError(accounts.map((account) => account.label));
  }
  const ranked = open.toSorted(
    (a, b) => roomLeft(b, routing) - roomLeft(a, routing)
  );
  const online = machines.filter((machine) => machine.state === "online");
  const home = online.find((machine) => machine.id === input.preferred);
  const place = home ?? online.at(0);
  if (!place) {
    throw new NoMachineError(machines.map((machine) => machine.name));
  }
  const [account] = ranked;
  log.info("placed", {
    account: account.label,
    left: roomLeft(account, routing),
    machine: place.name,
    over: ranked.slice(1).map((one) => one.label),
  });
  return { account: account.id, machine: place.id };
}
`;

/** An edit that rewrites a function: more rows than the card has room for. */
export const LONG_EDIT = gate("Edit", {
  file_path: "/home/you/cockpit/packages/hub/src/place-session.ts",
  old_string: BEFORE,
  new_string: AFTER,
});

/** A command of many lines, no reason given, so it stands open; a standing grant is offered. */
export const LONG_COMMAND = gate(
  "Bash",
  {
    command: [
      "set -euo pipefail",
      'stamp="$(date +%Y%m%d)"',
      "for host in obelisk nixbox build-box; do",
      '  echo "== $host"',
      '  ssh "$host" "systemctl --user stop cawco"',
      '  rsync -a --delete dist/ "$host:.local/share/cawco/app-$stamp/"',
      '  ssh "$host" "ln -sfn app-$stamp .local/share/cawco/app"',
      '  ssh "$host" "systemctl --user start cawco"',
      '  ssh "$host" "curl -fsS http://127.0.0.1:3456/health"',
      "done",
      'git tag -a "deploy-$stamp" -m "Deployed to three machines"',
      'git push origin "deploy-$stamp"',
    ].join("\n"),
  },
  {
    suggestions: [
      {
        type: "addRules",
        destination: "session",
        rules: [{ toolName: "Bash", ruleContent: "rsync:*" }],
      },
    ],
  }
);

/** A plan put to the person before the work starts. */
export const PLAN = gate("ExitPlanMode", {
  plan: [
    "## Move placement onto one ranking",
    "Today a session goes to the first signed-in account. It should go to the one with the most room left, on a machine that is online.",
    "### Steps",
    "1. Rank accounts by the room left in their tightest window.",
    "2. Leave out benched accounts, and name them in the refusal.",
    "3. Prefer the machine the session last ran on while it is online.",
    "4. Log the choice with the accounts it was weighed against.",
    "### What stays",
    "- A pinned account still wins over the ranking.",
    "- A session already running is never moved by this.",
    "### Check",
    "Start ten sessions on the scratch fleet and read where each went.",
  ].join("\n\n"),
});

const REASON =
  "GitHub wants your passkey to add the deploy key to the cockpit repository.";

/** A browser the agent needs the person in. */
export const BROWSER = gate(
  "mcp__cawco__browser_ask",
  { origin: "https://github.com", reason: REASON },
  {
    browserAsk: {
      artifactId: "0c5d1f7e-2a64-4b1c-9d3e-5f8a7b6c4d21",
      key: "project:cockpit",
      machineId: "build-box",
      origin: "https://github.com",
      reason: REASON,
    },
  }
);

const SIGN_IN =
  "Sign in so I can connect the bookings you asked for to your calendar.";

const signIn = (
  share: BrowserAskFrame["share"],
  key: BrowserAskFrame["key"] = "project:cockpit"
) =>
  gate(
    "mcp__cawco__browser_ask",
    { origin: "https://accounts.google.com", reason: SIGN_IN, site: "Google" },
    {
      browserAsk: {
        artifactId: "0c5d1f7e-2a64-4b1c-9d3e-5f8a7b6c4d21",
        key,
        machineId: "build-box",
        origin: "https://accounts.google.com",
        reason: SIGN_IN,
        site: "Google",
        share,
      },
    }
  );

/** A sign-in, kept by the project unless the person picks otherwise. */
export const SIGN_IN_ASK = signIn({ share: "project" });

/** A sign-in asked from a chat with no project. */
export const SIGN_IN_NO_PROJECT = signIn(
  { share: "project" },
  "machine:build-box"
);

/** A sign-in the agent asks to keep to itself. */
export const SIGN_IN_ALONE = signIn({
  share: "agent",
  why: "I only need your calendar once.",
});
