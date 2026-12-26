/**
 * Everything the daemon's modules send out through, in one value the daemon
 * constructs before it starts any of them (daemon.ts `startDaemon`). A module
 * takes its part where it is started or called (`Pick<AgentPorts, …>`), so
 * none runs with a callback nobody installed: the type has every field, and
 * the daemon's literal fails to compile without one.
 *
 * Every frame port forwards to the hub connection that is up (daemon.ts
 * `HubLine`). With none up, before the first or between two, the frame is
 * dropped.
 */
import type { AccountBorrowFrame } from "@cawco/core/accounts";
import type {
  BrowserFrame,
  BrowserHandedBackFrame,
  PasskeyQrFrame,
  PasskeyStatusFrame,
} from "@cawco/core/browser";
import type { CommandQueueFrame } from "@cawco/core/commands/controls";
import type { MachineSend } from "@cawco/core/envelopes";
import type { FolderMoveProgressFrame } from "@cawco/core/folder-move";
import type { MoveProgressFrame } from "@cawco/core/move";
import type { StageCloneFrame, StageFrame } from "@cawco/core/stage";
import type { RelayFrame } from "@cawco/core/stream-relay";
import type { WorkspaceCutFrame } from "@cawco/core/workspace/controls";

export interface AgentPorts {
  /** A borrower's ask for a fresh access token of a lender's sign-in (provider-accounts.ts). */
  readonly borrowAsk: (frame: AccountBorrowFrame) => void;
  /** The machine's browsers whole, told on each change (browser/browsers.ts). */
  readonly browsers: (frame: BrowserFrame) => void;
  /** A command's place in the slot queues (hub-command.ts). */
  readonly commandQueue: (frame: CommandQueueFrame) => void;
  /** An envelope a harness builds itself, or the supervisor hands off (session.ts `emit`). */
  readonly emit: (envelope: MachineSend) => void;
  /** How far a move of a project's folder is on this machine (folder-move.ts). */
  readonly folderMoveProgress: (frame: FolderMoveProgressFrame) => void;
  /** `work` on what is at `path`, a session's own folder it is in standing while it runs, cut again first when it is retired (own-folders.ts `within`): a stage is cut from it. */
  readonly inOwnFolder: <T>(path: string, work: () => Promise<T>) => Promise<T>;
  /** The machine this agent is: the browsers' and the relay's frames name it. */
  readonly machineId: string;
  /** A project move's progress (move.ts). */
  readonly moveProgress: (frame: MoveProgressFrame) => void;
  /** What the OpenCode harness does for the accounts here (provider-accounts.ts). */
  readonly opencodeAccounts: OpencodeAccountsHost;
  /** The FIDO URI of a passkey QR a take-over's bridge made for a WebAuthn ceremony (browser/shield.ts). */
  readonly passkeyQr: (frame: PasskeyQrFrame) => void;
  /** How the ceremony behind that QR goes on (browser/shield.ts). */
  readonly passkeyStatus: (frame: PasskeyStatusFrame) => void;
  /** The stream relay's state (browser/relay.ts). */
  readonly relay: (frame: RelayFrame) => void;
  /** A take-over the agent ended itself (browser/shield.ts). */
  readonly shield: (frame: BrowserHandedBackFrame) => void;
  /** A workspace's stage, where it is now (stage.ts). */
  readonly stage: (frame: StageFrame) => void;
  /** A place's stage clone, as the hub files it as a workspace (stage-clone.ts). */
  readonly stageClone: (frame: StageCloneFrame) => void;
  /** How far a workspace's cut is (workspace.ts `createWorkspace`). */
  readonly workspaceCut: (frame: WorkspaceCutFrame) => void;
}

/**
 * One of OpenCode's own sign-ins on this machine: a credential on the
 * machine's OpenCode server. 2.0 keeps them in that server's database, not in
 * a file (a 1.x `auth.json` is imported into it when 2.0 first converts the
 * 1.x database).
 */
export interface OpencodeOwnCredential {
  id: string;
  integrationID: string;
  value: Record<string, unknown>;
}

/** What the OpenCode harness does for the accounts here, through its servers. */
export interface OpencodeAccountsHost {
  /** Every session in the account's server's database moved to the machine's server, and that server ended. */
  carryOut: (accountId: string) => Promise<void>;
  /** Workspace `workspace`'s copy `copy` of one of them brought up to date before it is used (opencode.ts); why not, in the person's words, once the sign-in has run out. */
  freshSignIn: (workspace: string, copy: string) => Promise<string | undefined>;
  /** The credential OpenCode uses for each provider on the machine's server (CawCo's own never). */
  ownCredentials: () => Promise<OpencodeOwnCredential[]>;
  /** One of those removed from the machine's server. */
  removeOwnCredential: (id: string) => Promise<void>;
}
