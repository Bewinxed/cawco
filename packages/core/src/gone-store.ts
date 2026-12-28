import type { HarnessKind } from "./harness/kinds";

/** A harness's store of conversations on a machine that is not where it was (agent conversation-store.ts): its folder, `root`. */
export interface GoneStore {
  harness: HarnessKind;
  root: string;
}
