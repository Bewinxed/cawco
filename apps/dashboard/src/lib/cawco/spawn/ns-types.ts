import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";
import type { PermissionMode } from "@cawco/core/harness/modes";
import type { Component } from "svelte";
import type { SendExtras } from "../send-store";
import type { ForkSource } from "../stores/session-start.svelte";

/** One row of the `@` / `/` trigger menu (PORT-SPEC §2.3). */
export interface MenuItem {
  apply: () => void;
  hue: string;
  icon: Component;
  key: string;
  /** Its kind, in words (core `spawnWords.form.kinds`). */
  kind: string;
  label: string;
  /** What the chip becomes in the prompt that is sent: `@name` or `/name`. */
  serial: string;
}

/** A machine as the chip, popover and `@` menu draw it (§2.5, §7). */
export interface MachineItem {
  hue: string;
  icon: Component;
  id: string;
  load: string;
  name: string;
  online: boolean;
  os: string;
  /**
   * With a project chosen, where it is on this machine: its folder there,
   * or "will clone · 340 MB" when Start moves it there first.
   */
  place?: string;
}

/** A project as the chip, popover and `@` menu draw it (§2.7, §7). */
export interface ProjectItem {
  hue: string;
  id: string;
  /** The machine's name, when the list is every machine's (no machine chosen yet). */
  machine?: string;
  machineId: string;
  name: string;
  path: string;
}

/** A chip the prompt editor opens with, sent as nothing (continue mode's source session). */
export interface LeadChip {
  /** Drawn as the chip's icon. */
  harness: HarnessKind;
  key: string;
  label: string;
  /** The full name, shown on hover. */
  title: string;
}

/** Where the form opens, and on what. */
export interface SpawnPrefill {
  cwd?: string;
  /** A fork its source had no mode for: Start forks it, on the mode picked. */
  fork?: ForkSource;
  machineId?: string;
  projectId?: string;
  /**
   * The first prompt it opens with, attachments and all: a send another
   * session refused, picked up by a new one.
   */
  prompt?: { text: string; extras: SendExtras };
  /** It opens as a spin-off (a scratch session), as a project's Spin off asks. */
  spinOff?: boolean;
}

/** The session a continuation starts from, as the form shows and sends it. */
export interface ContinueSource {
  cwd: string;
  harness: HarnessKind;
  /** The id the hub knows it by: a cawco instance id, or a stored session's own id. */
  instanceId: string;
  machineId: string;
  model?: string;
  /**
   * The new session's harness, model and account, prefilled: a ChatGPT
   * session continued on the person's OpenAI API key (core `StallOffer`).
   * Absent: the form opens on its own picks.
   */
  target?: { account: string; harness: HarnessKind; model: string };
  title: string;
}

/**
 * The New Session form's picks and first prompt: what a start was submitted
 * with, and what the form is opened on again (a reload, a parked start).
 */
export interface SessionDraft {
  /** The account picked for the session; absent: placement chooses. */
  account?: string;
  /** Continue from the messages the session was asked alone (the person's; a delegate's brief and its parent's hand-offs): nothing is summarised. */
  asks: boolean;
  baseCwd: string;
  /** Start it clean: no instruction context (core `SpawnPayload.clean`); absent: with its context. */
  clean?: true;
  cwd: string;
  effort: EffortLevel | null;
  /** What rode the prompt: its images and attachments, as a send carries them. */
  extras: SendExtras;
  harness: HarnessKind;
  machineIds: string[];
  model: string;
  /** The checkout a move takes, by place id, as its Move from choice picked it; absent: none picked. */
  moveFrom?: string;
  /** None for a harness with no modes (pi), the one thing it may be. */
  permissionMode: PermissionMode | null;
  projectId?: string;
  prompt: string;
  repo?: string;
  scratch?: { baseCwd: string; worktree: boolean };
  summarizer: { harness: HarnessKind; model: string };
  usedModel: string;
}

/** One session a spawn asks for: its id, minted first, and how far its ask came. */
export interface ParkedAsk {
  /** The spawn went to the hub. */
  asked: boolean;
  instanceId: string;
  machineId: string;
  /** Its first prompt went (or it had none). */
  sent: boolean;
}

export interface ParkedStart {
  /** When its ask left for the hub (ms since the epoch); 0 before it did. */
  askedAt: number;
  /** Its sessions, by machine: a spawn's alone (a fork, a move and a continuation are the hub's to name). */
  asks: ParkedAsk[];
  /**
   * The project whose Caw it starts a conversation for (project/conversation.ts):
   * his panel says how it ended, and lets it go.
   */
  caw?: string;
  /** The session it continues: the form opens continuing it. */
  continueFrom?: ContinueSource;
  /** The picks and prompt it was started with: the form opens on them again. */
  draft: SessionDraft;
  /** Why it did not start, in the error formula; "" unless failed. */
  error: string;
  id: string;
  /** The hub's job, for a continuation. */
  job?: string;
  /** What the form was opened with (its machine, folder, project, a fork). */
  prefill?: SpawnPrefill;
  /** What it is doing now, while it runs. */
  stage: string;
  state: "running" | "failed" | "started";
  /** The session it started, to open. */
  target?: string;
  /** How it failed has been told: the form showed it, or its toast was put away. */
  told?: boolean;
}
