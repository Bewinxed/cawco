/**
 * A read made on a machine with its own forge sign-in (agent
 * forges/forge.ts `forgeRead`): a pull or merge request or an issue as its
 * forge says it now, for what finished work made (core linked.ts) and no
 * project's link has the hub read; and which forge a repository's host is,
 * for a commit's page.
 */
import type {
  ForgeId,
  MirrorState,
  PullDetails,
} from "@cawco/providers/provider";

/** The machine control: args `[ForgeReadAsk]`, answers a {@link ForgeReadVerdict}. */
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
  /** A pull or merge request's checks and review decision; null for an issue, or a forge that said none. */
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
