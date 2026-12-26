/**
 * The way back from a send the hub refused (core `SendRefusal`), as its row
 * offers it: what happened and why, in the error formula's words (DESIGN.md, Voice),
 * and the actions that recover from it, wired to what the dashboard already
 * does — the account's sign-in page, the session menu's move to another
 * account, the New session dialog, the session a newer work item runs in,
 * the session's own permission picker (ModePick).
 *
 * It is read against the fleet as it stands now, not as it stood when the
 * send failed: once the account is signed in, the session has moved, or the
 * machine is back, what refused the send no longer holds, and the row says
 * so and offers Send again.
 */
import type { Account } from "@cawco/core/accounts";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { machineLabel } from "@cawco/core/machine-names";
import type { ModeAsk, SendRefusal } from "@cawco/core/session-messages";
import { nameOf, providerName, signinState } from "../accounts/model.svelte";
import { signedInHere } from "../accounts/switch.svelte";
import { type BoardRow, conversationHref } from "../links";
import { permissionModeLabel } from "../permission-modes";
import { accountsStore } from "../stores/accounts.svelte";
import { boardStore } from "../stores/board.svelte";
import { speakerName } from "./speaker";

/** One way back, as a row action draws it. */
export type RecoveryAction =
  | { kind: "link"; label: string; href: string }
  | { kind: "move"; account: Account }
  | { kind: "new-session"; machineId: string; projectId?: string }
  | { kind: "mode"; machineId: string; harness: HarnessKind };

export interface SendRecovery {
  /** What recovers from it while it holds. */
  actions: RecoveryAction[];
  /**
   * A question, not a failure: the line stands alone, never after "Couldn't
   * send that message." (no permission mode named yet: the row asks for one).
   */
  asks?: true;
  /** What refused the send still holds: sending it again would fail the same way. */
  holds: boolean;
  /** What happened and why, after "Couldn't send that message." */
  line: string;
}

const machineOf = (machineId: string): string => {
  const machine = boardStore.machines.find(
    (one) => one.machineId === machineId
  );
  return machine ? machineLabel(machine.hostname) : machineId;
};

const accountOf = (accountId: string): Account | undefined =>
  accountsStore.accounts?.accounts.find((one) => one.id === accountId);

function signedOut(
  refusal: Extract<SendRefusal, { kind: "account-signed-out" }>,
  session: BoardRow
): SendRecovery {
  const machine = machineOf(refusal.machineId);
  const account = accountOf(refusal.accountId);
  const named = account ? nameOf(account) : "Its account";
  if (session.accountId && session.accountId !== refusal.accountId) {
    const now = accountOf(session.accountId);
    return {
      line: `This session runs on ${now ? nameOf(now) : "another account"} now.`,
      holds: false,
      actions: [],
    };
  }
  const signins = accountsStore.accounts?.signins ?? [];
  if (
    signinState(signins, refusal.accountId, refusal.machineId) === "signed-in"
  ) {
    return {
      line: `${named} is signed in on ${machine} now.`,
      holds: false,
      actions: [],
    };
  }
  const why = signins.find(
    (one) =>
      one.accountId === refusal.accountId && one.machineId === refusal.machineId
  )?.reason;
  const key = account?.kind === "api_key";
  return {
    line:
      key && why
        ? `${providerName(account.provider)} refused this key. ${why}`
        : `${named} isn't signed in on ${machine}, so this session can't run there. The message is kept here.`,
    holds: true,
    actions: [
      {
        kind: "link",
        label: key ? "Send another key" : `Sign in on ${machine}`,
        href: `/config/accounts/${encodeURIComponent(refusal.accountId)}`,
      },
      ...signedInHere(session)
        .filter((one) => one.id !== refusal.accountId)
        .map((one) => ({ kind: "move" as const, account: one })),
    ],
  };
}

/**
 * What a refused send's row says and offers, or null for a refusal nothing
 * here recovers from (one only another session's message meets: finished
 * work it may not continue).
 */
export function recoveryOf(
  refusal: SendRefusal,
  session: BoardRow
): SendRecovery | null {
  switch (refusal.kind) {
    case "account-signed-out":
      return signedOut(refusal, session);
    case "no-account": {
      const machine = machineOf(refusal.machineId);
      if (signedInHere(session).length > 0) {
        return {
          line: `An account is signed in on ${machine} now.`,
          holds: false,
          actions: [],
        };
      }
      return {
        line: `No account this session can run on is signed in on ${machine}. The message is kept here.`,
        holds: true,
        actions: [
          {
            kind: "link",
            label: `Sign in on ${machine}`,
            href: "/config/accounts",
          },
        ],
      };
    }
    // Refused by a hub from before one kept the person's messages for an
    // offline machine: sent again, it waits there or goes.
    case "machine-away": {
      const machine = machineOf(refusal.machineId);
      const back =
        boardStore.machines.find((one) => one.machineId === refusal.machineId)
          ?.status === "online";
      return {
        line: back
          ? `${machine} is connected again.`
          : `${machine} is offline. Sent again, it goes once ${machine} is back.`,
        holds: false,
        actions: [],
      };
    }
    case "item-superseded":
      return {
        line: `This work item is finished, and its workspace has moved on to ${refusal.latest.title}.`,
        holds: true,
        actions: refusal.latest.instanceId
          ? [
              {
                kind: "link",
                label: `Open ${refusal.latest.title}`,
                href: conversationHref(
                  refusal.latest.instanceId,
                  boardStore.instanceIndex
                ),
              },
            ]
          : [],
      };
    case "workspace-archived":
      return {
        line: "This work item is finished, and its files were removed when it finished. The message is kept here; a new session can pick the work up with it.",
        holds: true,
        actions: [
          {
            kind: "new-session",
            machineId: session.machineId,
            ...(session.projectId ? { projectId: session.projectId } : {}),
          },
        ],
      };
    case "item-closed":
      return null;
    default:
      return null;
  }
}

/**
 * A send that has to wake a session with no permission mode it can wake on
 * (core `ModeAsk`): none named, or one its machine doesn't take (`refused`,
 * named here in the dashboard's words). The row asks for one with the
 * session's picker, never saying the hub's refusal. Once its row names
 * another mode (a pick here, or the session's own card), it wakes on that,
 * and Send again goes.
 */
export function modeAskRecovery(ask: ModeAsk, session: BoardRow): SendRecovery {
  if (session.permissionMode && session.permissionMode !== ask.refused) {
    return {
      line: "This session has a permission mode now.",
      holds: false,
      actions: [],
    };
  }
  const action: RecoveryAction = {
    kind: "mode",
    machineId: ask.machineId,
    harness: ask.harness,
  };
  if (ask.refused) {
    return {
      line: `${machineOf(ask.machineId)}'s ${speakerName(ask.harness)} doesn't take ${permissionModeLabel(ask.refused)}. Choose a mode it takes, and the message goes.`,
      holds: true,
      asks: true,
      actions: [action],
    };
  }
  return {
    line: "Choose a permission mode for this session, and the message goes.",
    holds: true,
    asks: true,
    actions: [action],
  };
}
