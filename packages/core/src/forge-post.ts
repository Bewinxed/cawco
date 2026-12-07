/**
 * A write made on a machine with its own sign-in (provider spec §2.8, D4):
 * a session's `forge_post`, a landing's pull or merge request, usability
 * feedback. The hub's write door (hub writes.ts) sends the machine one
 * {@link MachineWriteOp} for a repository; the machine finds the forge its
 * host is on and its CLI's sign-in there (agent forges/forge.ts `forgeOn`),
 * makes that provider's client, runs its `writes.run`, and answers what it
 * made, which the door records.
 */
import type {
  ForgeId,
  MirrorState,
  ProviderId,
  PullDetails,
  WriteMade,
  WriteOp,
} from "@cawco/providers/provider";
import { ForgeAskSchema } from "./stored-shapes";

/** The writes a machine makes with its own sign-in: every one GitLab's and Gitea's providers have, and a marked issue found. */
const MACHINE_WRITE_OPS = [
  "issue.create",
  "issue.update",
  "comment.create",
  "change-request.open",
  "issue.find-marked",
] as const;
export type MachineWriteOp = Extract<
  WriteOp,
  { op: (typeof MACHINE_WRITE_OPS)[number] }
>;

/** Whether a write is one a machine makes with its own sign-in. */
export const isMachineWrite = (op: WriteOp): op is MachineWriteOp =>
  MACHINE_WRITE_OPS.some((one) => one === op.op);

/**
 * The machine control the write door reaches (agent forges/forge.ts
 * `forgePost`): args `[ForgeAsk]`; answers what the write came to there.
 */
export const CONTROL_FORGE_POST = "forgePost";

/**
 * A write as the hub sends it to a machine: the repository by URL or
 * `host/path`, and the write, one of {@link MACHINE_WRITE_OPS} (the write
 * door sends no other; the provider refuses one it has none of).
 */
export interface ForgeAsk {
  readonly op: WriteOp;
  readonly repo: string;
}

/** A forge ask read off the wire; undefined when it is none. */
export const readForgeAsk = (value: unknown): ForgeAsk | undefined => {
  const read = ForgeAskSchema.safeParse(value);
  return read.success ? read.data : undefined;
};

/**
 * What a write came to on the machine: written on `provider`'s `host`, in
 * `container` (as the mirror keys it: lower case), with what it made; or
 * refused before it reached a forge (no repository named, no sign-in
 * there), or by the forge, in words.
 */
export type ForgeVerdict =
  | {
      readonly container: string;
      readonly host: string;
      readonly kind: "written";
      readonly made: WriteMade;
      readonly provider: ProviderId;
    }
  | { readonly kind: "refused"; readonly why: string };

/**
 * A read made on a machine with its own sign-in (agent forges/forge.ts
 * `forgeRead`): what a result chip (core linked.ts) shows of a pull or
 * merge request or an issue no project's link has the hub read, and which
 * forge a repository's host is, for a commit's page. Args `[ForgeReadAsk]`.
 */
export const CONTROL_FORGE_READ = "forgeRead";

/** An item's address (a pull or merge request, an issue), or a repository's, to read on its forge. */
export interface ForgeReadAsk {
  readonly url: string;
}

/** An item as its forge said it now. */
export interface ForgeItemSaid {
  /** Who opened it, by login; null when the forge named no one. */
  readonly author: string | null;
  /** When the forge last changed it, ms epoch; null when it said not. */
  readonly changedAt: number | null;
  /** A pull or merge request's reviewers and checks; null for an issue, or a forge that said none. */
  readonly pull: PullDetails | null;
  /** How the forge numbers it: `#12`, `!7`. */
  readonly ref: string;
  /** Its state as the mirror words them (`open`, `draft`, `merged`, `closed`, `canceled`); null when the forge gave none. */
  readonly state: MirrorState | null;
  /** The forge's own word for its state. */
  readonly stateName: string;
  readonly title: string;
}

/**
 * What a read came to on the machine: the forge the host is (with its
 * login's host, port and all), and the item as it is there when one was
 * asked; or why there is none, in words.
 */
export type ForgeReadVerdict =
  | {
      readonly forge: ForgeId;
      readonly host: string;
      readonly item: ForgeItemSaid | null;
      readonly kind: "read";
    }
  | { readonly kind: "refused"; readonly why: string };
