/**
 * A new hub's onboarding: where the person stands between opening CawCo and
 * their first agent at work. It holds no steps to walk: what the computer,
 * its agents and its folders are is read off the machine, and the one screen
 * shown is the first thing not settled (a computer, an agent, a sign-in),
 * else the request itself.
 *
 * The request is New Session's own draft and start (spawn/), so the hub's
 * checks, its refusals and a reload in the middle go as they do there: the
 * start is parked, the words stay until it took, and a failed one says why
 * over them. What a sign-in was pressed for goes on by itself once it is
 * done. The words are kept in the draft store and the picks in the tab, so
 * a reload stands where it was.
 */

import type { ProviderChoice } from "@cawco/core/accounts";
import { choiceKey } from "@cawco/core/accounts";
import {
  type BackoffPolicy,
  backoffWait,
  RETRY_FIRST_MS,
} from "@cawco/core/backoff";
import { detach } from "@cawco/core/detach";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { descriptorOf, harnessName } from "@cawco/core/harness/kinds";
import { LET_GO } from "@cawco/core/let-go";
import { machineLabel } from "@cawco/core/machine-names";
import { repoPath } from "@cawco/core/protocol";
import { firstRunWords } from "@cawco/core/words/onboarding";
import { onMount, tick, untrack } from "svelte";
import { z } from "zod";
import { failureWords, unreachable } from "#lib/platform/hub-read.js";
import { newId } from "#lib/platform/id.js";
import { goto } from "$app/navigation";
import { choicesOf } from "../accounts/model.svelte";
import { fixHarness } from "../harness-block.svelte";
import { runsOnOwnStore } from "../harness-offer.svelte";
import { didntAnswer } from "../hub/control";
import { waitingMachines } from "../hub-auth.svelte";
import { conversationHref } from "../links";
import { spawning } from "../spawn/new-session.svelte";
import { NewSessionDraft } from "../spawn/new-session-draft.svelte";
import { dropStart, parkKey } from "../spawn/parked.svelte";
import { parkedStart } from "../spawn/parked-list.svelte";
import { startSession } from "../spawn/start-session.svelte";
import { HarnessKindSchema } from "../stored-shapes";
import { boardStore } from "../stores/board.svelte";
import { firstRunLeaves, firstRunOver } from "../stores/first-run.svelte";
import { TabDraft } from "../tab-draft.svelte";
import { keepDraft } from "../transcript/keep-draft.svelte";
import { TRY_AGAIN } from "../unanswered";
import {
  agentsOn,
  atHome,
  type FoundAgent,
  type FoundFolder,
  foldersOn,
  freeModelOn,
  isFresh,
  OFFERED,
  ownModelOf,
  parentOf,
} from "./found";
import { SigningIn, usualWay } from "./signing-in.svelte";
import { travel } from "./words-travel";

/** The draft store's box for the first request. */
const WORDS_BOX = "first-run";

/** How long who signed in is said, where nothing waited on it. Our call. */
const READ_MS = 1600;

/** How long a request waits, after a sign-in, for the hub to say it can start: its machine reads an account's models in seconds. Past it the page says what holds it. Our call. */
const READY_MS = 45_000;

/** How folders that weren't read whole are read again: often at first, then once in a while. Our call. */
const FOLDER_READS: BackoffPolicy = {
  firstMs: RETRY_FIRST_MS,
  mostMs: 15_000,
  giveUp: { never: "no folder is offered until one read is answered" },
};

/** How long a check that failed rests before a waiting request asks it again. Our call. */
const CHECK_AGAIN_MS = 2000;

/** What a refused install says: what happened, why, and what to press. */
export interface InstallRefused {
  /** What to press, where `why` doesn't say. */
  again?: string;
  title: string;
  why: string;
}

/** The screen shown: the first thing not settled. */
export type OnboardingStep =
  "reading" | "machine" | "agent" | "sign-in" | "ask";

export class Onboarding {
  readonly draft: NewSessionDraft;
  readonly #kept = new TabDraft(
    "cawco:first-run",
    z.object({
      /** The agent picked, or put on the computer here. */
      harness: HarnessKindSchema.nullable(),
      /** The folder picked; null: the first found. */
      folder: z.string().nullable(),
      /** The account being signed in, by its way's key; `""` while the ways are listed. */
      way: z.string().nullable(),
      /** OpenCode runs on its free model: the person said so, in place of a sign-in. */
      free: z.boolean(),
      /** The sign-in was pressed for the request: it starts once signed in. */
      goesOn: z.boolean(),
    }),
    () => ({
      harness: null,
      folder: null,
      way: null,
      free: false,
      goesOn: false,
    })
  );
  readonly #words: { discard: () => void };
  /** The model the agent on its own store there would start on, once it has said. */
  #own = $state.raw<{ model: string | null } | null>(null);
  /** It is being asked. */
  #naming = $state(false);
  /** The folders found on the computer; null until it has answered. */
  folders = $state.raw<FoundFolder[] | null>(null);
  /** A folder picked by hand that the computer says is not there yet. */
  #fresh = $state.raw<string | null>(null);
  #signing = $state.raw<SigningIn | null>(null);
  /**
   * The agent being put on the computer from this page: installing from the
   * press until the computer says it is there, whichever of its reports
   * (the tool's, the agent's) comes first.
   */
  #putting = $state<HarnessKind | null>(null);
  /** The computer has said a word of it since: only then is its install under way. */
  #took = $state(false);
  /** An install that was refused, or never answered: what happened to which agent, and the way on. */
  #refused = $state.raw<(InstallRefused & { kind: HarnessKind }) | null>(null);
  /** The person asked the hub again ({@link again}): its next answer is final, not waited past. */
  #once = $state(false);
  /**
   * The agent a sign-in here just finished for. The sign-in's own answer is
   * the newest word on it: the computer's report, the hub's accounts and its
   * check of the start each say so a moment later, and what they said before
   * doesn't stand meanwhile. Null once all of them have.
   */
  #signedInTo = $state<HarnessKind | null>(null);
  /** Who just signed in, for {@link READ_MS}. */
  #came = $state.raw<{ who: string | null } | null>(null);
  /** The session this page is opening. */
  #opened: string | null = null;
  /** The row the request is sent as, which its words go into. */
  #command = "";
  /** The request's words as the page draws them. */
  drawn: HTMLElement | null = null;
  /** The words are on their way into their conversation: the page clears off the app. */
  leaves = $state(false);

  constructor() {
    const left = parkedStart(spawning.shown);
    this.draft = new NewSessionDraft({}, left?.draft);
    this.#words = keepDraft(
      this.draft.prompt,
      () => {
        const { shown } = spawning;
        return shown && parkedStart(shown) ? parkKey(shown) : WORDS_BOX;
      },
      { words: () => left?.draft.prompt ?? "" }
    );
    onMount(() => this.#kept.keep());

    // The draft follows what is picked here: the agent, its computer, the folder.
    $effect(() => {
      const { machine, agent, folder, free } = this;
      const own = this.#own;
      untrack(() => {
        if (machine) {
          this.draft.machineIds = [machine.machineId];
        }
        if (agent) {
          this.draft.harnessPick = agent.kind;
          this.draft.model = free ?? own?.model ?? "";
        }
        if (folder && this.draft.repo === undefined) {
          this.draft.cwd = folder.path;
        }
      });
    });
    // The model an agent on its own store starts on: its own word, for the
    // hub names none there (start-models.ts).
    const asksOwn = $derived.by(() => {
      const { agent, machine, folder } = this;
      return machine?.status === "online" &&
        agent?.state === "ready" &&
        folder &&
        runsOnOwnStore(agent.kind, machine.machineId)
        ? `${machine.machineId} ${agent.kind} ${folder.path}`
        : null;
    });
    $effect(() => {
      const key = asksOwn;
      this.#own = null;
      this.#naming = key !== null;
      const { agent, machine, folder } = untrack(() => ({
        agent: this.agent,
        machine: this.machine,
        folder: this.folder,
      }));
      if (!(key && agent && machine && folder)) {
        return;
      }
      let here = true;
      detach(
        ownModelOf(machine, agent.kind, folder.path).then((model) => {
          if (here) {
            this.#own = { model };
            this.#naming = false;
          }
        }),
        "ownModelOf"
      );
      return () => {
        here = false;
      };
    });
    // The agent pressed for shows on the computer: its install is under way.
    $effect(() => {
      const { machine } = this;
      const kind = this.#putting;
      if (
        machine &&
        kind &&
        agentsOn(machine).some((one) => one.kind === kind)
      ) {
        this.#took = true;
      }
    });
    // The computer's folders, read once it is there.
    const online = $derived(
      this.machine?.status === "online" ? this.machine.machineId : null
    );
    $effect(() => {
      const id = online;
      if (!id) {
        return;
      }
      const reading = new AbortController();
      const home = untrack(() => this.machine?.home);
      detach(this.#readFolders(id, home, reading.signal), "foldersOn");
      return () => reading.abort(LET_GO);
    });
    // Whether one picked by hand is there yet, asked of the computer.
    const byHand = $derived.by(() => {
      const { folder } = this.#kept.value;
      return folder &&
        this.folders &&
        !this.folders.some((one) => one.path === folder)
        ? folder
        : null;
    });
    $effect(() => {
      const id = online;
      const path = byHand;
      if (!(id && path)) {
        return;
      }
      const reading = new AbortController();
      detach(this.#readPicked(id, path, reading.signal), "isFresh");
      return () => reading.abort(LET_GO);
    });
    // A sign-in a reload left under way is taken up again, once the
    // accounts it is read from are here.
    $effect(() => {
      const { way } = this.#kept.value;
      const { machine, agent } = this;
      if (!way || this.#signing || !machine || !agent) {
        return;
      }
      const row = choicesOf().find((one) => choiceKey(one) === way);
      if (row) {
        untrack(() => {
          this.#signing = new SigningIn(agent.kind, machine.machineId, row);
        });
      }
    });
    // Signed in, by the sign-in's own answer; or by the computer's word,
    // where nobody was here to hear that (a reload as it was approved).
    $effect(() => {
      const signing = this.#signing;
      if (
        signing?.done ||
        (signing && !signing.live && this.agent?.state === "ready")
      ) {
        untrack(() => detach(this.signedIn(), "signedIn"));
      }
    });
    // Everything else has heard of a sign-in made here: their word stands again.
    $effect(() => {
      const kind = this.#signedInTo;
      const { machine } = this;
      if (!(kind && machine)) {
        return;
      }
      const reported = agentsOn(machine).find((one) => one.kind === kind);
      const { check, refusal } = this.draft;
      const unchecked =
        this.#settling && (check.pending || refusal?.fix === "sign-in");
      if (reported?.state !== "signed-out" && !unchecked) {
        untrack(() => {
          this.#signedInTo = null;
        });
      }
    });
    // Or they never do, and what they say is what there is.
    $effect(() => {
      if (this.#signedInTo) {
        const late = setTimeout(() => {
          this.#signedInTo = null;
        }, READY_MS);
        return () => clearTimeout(late);
      }
    });
    // A request pressed for goes by itself once it can ({@link #verdict}):
    // one that waited on a sign-in, and one pressed before the page knew.
    $effect(() => {
      if (!(this.goesOn && this.step === "ask")) {
        return;
      }
      switch (this.#verdict) {
        case "goes":
          untrack(() => this.#start());
          return;
        case "held":
          this.#kept.value.goesOn = false;
          return;
        case "unanswered": {
          const { check } = this.draft;
          const soon = setTimeout(() => check.again(), CHECK_AGAIN_MS);
          return () => clearTimeout(soon);
        }
        case "waits":
          return;
        default:
          return this.#verdict satisfies never;
      }
    });
    // However it is held, it waits so long and no longer.
    const waits = $derived(this.goesOn && this.step === "ask");
    $effect(() => {
      if (waits) {
        const late = setTimeout(() => {
          this.#kept.value.goesOn = false;
        }, READY_MS);
        return () => clearTimeout(late);
      }
    });
    // It started: its conversation opens, the words travelling into it.
    $effect(() => {
      const start = this.showing;
      if (start?.state === "started" && start.target) {
        const { id, target } = start;
        untrack(() => detach(this.#open(id, target), "open"));
      }
    });
  }

  // ── What is there ──────────────────────────────────────────────────────
  /** The computer: the one online, else the one known. */
  readonly machine = $derived(
    boardStore.machines.find((one) => one.status === "online") ??
      boardStore.machines[0] ??
      null
  );
  /** One that asks to join, while none has. */
  readonly waiting = $derived(waitingMachines()[0] ?? null);
  readonly machineName = $derived(
    this.machine ? machineLabel(this.machine.hostname) : ""
  );
  /** The agents on it; null until it has said. */
  readonly agents = $derived.by((): FoundAgent[] | null => {
    if (!this.machine?.harnesses) {
      return null;
    }
    const there = agentsOn(this.machine).map((one) =>
      one.kind === this.#signedInTo && one.state === "signed-out"
        ? { ...one, state: "ready" as const }
        : one
    );
    const kind = this.#took ? this.#putting : null;
    return kind && !there.some((one) => one.kind === kind)
      ? [...there, { kind, name: harnessName(kind), state: "installing" }]
      : there;
  });
  /** The agent whose card was just pressed, until the computer takes it or refuses. */
  readonly asked = $derived(this.#took ? null : this.#putting);
  /** The agent the request goes to: the pick, else the first that can start, else the first there. */
  readonly agent = $derived.by((): FoundAgent | null => {
    const all = this.agents ?? [];
    const { harness } = this.#kept.value;
    return (
      all.find((one) => one.kind === harness) ??
      all.find((one) => one.state === "ready") ??
      all[0] ??
      null
    );
  });
  /** The refused install, while the computer shows nothing of that agent since: one it has there, or is putting there after all, speaks for itself. */
  readonly refused = $derived.by((): InstallRefused | null => {
    const refused = this.#refused;
    const there = this.agents?.find((one) => one.kind === refused?.kind);
    return !there || there.state === "outdated" ? refused : null;
  });
  /** No agent is there, and every install tried here failed. */
  readonly agentless = $derived(
    this.agents?.every((one) => one.state === "failed") === true
  );
  /** The folders offered: those found, with one picked by hand before them; the fresh one where there is none. */
  readonly offered = $derived.by((): FoundFolder[] => {
    const found = this.folders ?? [];
    const { folder } = this.#kept.value;
    return folder && !found.some((one) => one.path === folder)
      ? [
          {
            path: folder,
            name: folder.split("/").filter(Boolean).at(-1) ?? folder,
            ...(folder === this.#fresh ? { fresh: true } : {}),
          },
          ...found.slice(0, 3),
        ]
      : found;
  });
  /** The folder the work runs in; null until the computer's are read. */
  readonly folder = $derived.by((): FoundFolder | null => {
    if (this.folders === null) {
      return null;
    }
    const { folder } = this.#kept.value;
    return (
      this.offered.find((one) => one.path === folder) ?? this.offered[0] ?? null
    );
  });
  /** The computer's home folder. */
  readonly home = $derived(this.machine?.home);
  /** The repository the work is cloned from, where one was picked. */
  readonly cloning = $derived.by(() => this.draft.repo?.trim() || null);
  /** Where the person's folders stand: beside the first found, else their home. */
  readonly beside = $derived.by(() => {
    const first = this.folders?.[0]?.path;
    return first ? parentOf(first) : (this.home ?? "~");
  });
  /** What the place the work runs in is called; null while it is only a folder still to be made. */
  readonly place = $derived.by((): string | null => {
    if (this.cloning) {
      return repoPath(this.cloning).split("/").at(-1) ?? null;
    }
    return this.folder?.fresh ? null : (this.folder?.name ?? null);
  });

  readonly showing = $derived(parkedStart(spawning.shown));
  readonly starting = $derived(
    this.showing?.state === "running" || this.showing?.state === "started"
  );
  readonly signing = $derived(this.#signing);
  /** The ways to sign in are listed, none picked yet. */
  readonly choosing = $derived(this.#kept.value.way === "");
  readonly goesOn = $derived(this.#kept.value.goesOn);
  /** Who just signed in, where no request waited on it: one that did goes at once. */
  readonly came = $derived(this.#came);

  /** The free model the agent has with nobody signed in, which the person may choose. */
  readonly freeModel = $derived(
    this.agent && this.machine
      ? freeModelOn(this.machine, this.agent.kind)
      : undefined
  );
  /** That model, chosen: the request runs on it. */
  readonly free = $derived(this.#kept.value.free ? this.freeModel : undefined);
  /** The agent was signed in to a moment ago, and what is known of it is still catching up ({@link #signedInTo}). */
  readonly #settling = $derived(
    this.agent !== null && this.agent.kind === this.#signedInTo
  );
  /** The agent has no sign-in to start on: by the machine's report, else by the hub's check of the start. */
  readonly signedOut = $derived.by(
    () =>
      !(this.free || this.#settling) &&
      (this.agent?.state === "signed-out" ||
        this.draft.refusal?.fix === "sign-in")
  );
  /**
   * The agent may well be signed in in the person's own terminal, which
   * counts for nothing here (descriptor `homeLogin`): said beside the press.
   * One just put there from this page is in nobody's terminal yet.
   */
  readonly asksItsOwn = $derived(
    this.signedOut &&
      this.agent !== null &&
      this.agent.kind !== this.#putting &&
      descriptorOf(this.agent.kind).homeLogin !== "credentials"
  );
  /** The agent is there and signed in. */
  readonly ready = $derived(
    (this.agent?.state === "ready" || this.free !== undefined) &&
      !this.signedOut
  );
  /** The account a sign-in goes straight to, the agent's usual one; null where it takes several, and the press lists them. */
  readonly accountName = $derived.by(
    () => (this.agent && usualWay(this.agent.kind)?.name) ?? null
  );

  /**
   * The computer is there, or was a moment ago and is on its way back (its
   * agent restarting): the screen stays under the person's hands, and the hub
   * holds a Start pressed meanwhile. Past its window for that, it isn't connected.
   */
  readonly #there = $derived(
    this.machine?.status === "online" ||
      (this.folders !== null &&
        (this.machine?.reconnectingUntil ?? null) !== null)
  );
  readonly step = $derived.by((): OnboardingStep => {
    if (this.starting) {
      return "ask";
    }
    if (!boardStore.fleetRead) {
      return "reading";
    }
    if (!this.#there) {
      return "machine";
    }
    if (this.agents === null) {
      return "reading";
    }
    if (
      this.agents.length === 0 ||
      (this.agentless && this.#kept.value.harness === null)
    ) {
      return "agent";
    }
    return this.#kept.value.way === null ? "ask" : "sign-in";
  });

  /**
   * Reads the computer's folders until each read of it was answered. Those
   * found stand at once, and what a later read adds comes after them, so
   * none moves under a hand; with none found, nothing is said to be missing
   * while a read failed.
   */
  async #readFolders(
    machineId: string,
    home: string | undefined,
    left: AbortSignal
  ): Promise<void> {
    let shown: FoundFolder[] = [];
    for (let failed = 0; !left.aborted; failed += 1) {
      const { found, whole } = await foldersOn(machineId, home);
      if (left.aborted) {
        return;
      }
      const held = new Set(shown.map((one) => one.path));
      const more = found.filter((one) => !held.has(one.path));
      shown = [...shown, ...more].slice(0, OFFERED);
      if (shown.length > 0 || whole || failed >= 2) {
        this.folders = shown;
      }
      if (whole) {
        return;
      }
      const wait = backoffWait(FOLDER_READS, failed + 1);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  /** Asks the computer whether `path`, picked by hand, is there yet, until it answers. */
  async #readPicked(
    machineId: string,
    path: string,
    left: AbortSignal
  ): Promise<void> {
    for (let failed = 1; !left.aborted; failed += 1) {
      const fresh = await isFresh(machineId, path);
      if (left.aborted) {
        return;
      }
      if (fresh !== null) {
        this.#fresh = fresh ? path : null;
        return;
      }
      const wait = backoffWait(FOLDER_READS, failed);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  // ── What the person does ───────────────────────────────────────────────
  pickAgent(kind: HarnessKind): void {
    // Who signed in was said of the agent before.
    this.#came = null;
    this.#kept.value.harness = kind;
    this.#kept.value.goesOn = false;
  }

  /** Back to the agents to install, after one that didn't. */
  otherAgent(): void {
    this.#refused = null;
    this.#kept.value.harness = null;
  }

  pickFolder(path: string): void {
    const at = atHome(path, this.home);
    this.draft.repo = undefined;
    this.#kept.value.folder = at;
    this.draft.cwd = at;
  }

  /** The work starts in a clone of `repo`, made in `into`. */
  clone(repo: string, into: string): void {
    this.draft.repo = repo;
    this.draft.cwd = atHome(into, this.home);
  }

  /** What puts a refused install right: its card again, or the act that asked for it. */
  #wayOn(agent: string): string {
    return this.step === "agent"
      ? firstRunWords.install.again(agent)
      : TRY_AGAIN;
  }

  /** Puts an agent on the computer; the request can be written meanwhile. */
  async install(kind: HarnessKind): Promise<void> {
    const { machine } = this;
    if (!machine || this.asked) {
      return;
    }
    const agent = harnessName(kind);
    const said = firstRunWords.install;
    this.pickAgent(kind);
    this.#refused = null;
    this.#took = false;
    this.#putting = kind;
    try {
      const read = await fixHarness(machine.machineId, kind);
      if (read.kind === "unanswered") {
        this.#putting = null;
        this.#refused = {
          kind,
          title: said.notThere(agent, this.machineName),
          why: didntAnswer(machine.machineId, read, {
            outcome: said.notKnown(agent),
            again: this.#wayOn(agent),
          }),
        };
      } else {
        this.#took = true;
      }
    } catch (error) {
      this.#putting = null;
      this.#refused = {
        kind,
        title: firstRunWords.ask.notInstalled(agent, this.machineName),
        why: failureWords(error),
        // A hub that wasn't reached says its own way back.
        ...(unreachable(error) ? {} : { again: this.#wayOn(agent) }),
      };
    }
  }

  /** Signs the agent in: straight to its usual account, or to the ways it takes. Called in the press itself, which opens the tab. */
  signIn(): void {
    if (!(this.agent && this.machine)) {
      return;
    }
    this.#kept.value.goesOn = this.draft.prompt.text.trim() !== "";
    this.#once = false;
    const usual = usualWay(this.agent.kind);
    if (usual) {
      this.signInWith(usual);
    } else {
      this.#kept.value.way = "";
    }
  }

  /** One way picked: its sign-in begins, but for a key, which is typed first. */
  signInWith(way: ProviderChoice): void {
    const { agent, machine } = this;
    if (!(agent && machine)) {
      return;
    }
    const before = this.#signing;
    if (before && choiceKey(before.way) !== choiceKey(way)) {
      detach(before.leave(), "leave");
    }
    const next =
      before && choiceKey(before.way) === choiceKey(way)
        ? before
        : new SigningIn(agent.kind, machine.machineId, way);
    this.#signing = next;
    this.#kept.value.way = choiceKey(way);
    if (next.flow?.phase === "idle") {
      detach(next.open(), "open the sign-in");
    }
  }

  /** OpenCode on its free model, with nobody signed in. */
  useFree(): void {
    this.#kept.value.free = true;
    this.#kept.value.way = null;
  }

  /** Lists every way the agent signs in. */
  otherWays(): void {
    this.#kept.value.way = "";
  }

  /** Back to the request, the sign-in's link or code kept for a return. */
  back(): void {
    this.#kept.value.way = null;
    this.#kept.value.goesOn = false;
  }

  /** The sign-in is done: back to the request, which goes if it was waiting. */
  async signedIn(): Promise<void> {
    const signing = this.#signing;
    if (!this.goesOn) {
      this.#came = { who: signing?.who ?? null };
      setTimeout(() => {
        this.#came = null;
      }, READ_MS);
    }
    this.#signedInTo = signing?.harness ?? null;
    this.#kept.value.way = null;
    this.#signing = null;
    await signing?.settle();
  }

  /** Asks the hub again whether the start may go, which it does at once if so. */
  again(): void {
    this.#kept.value.goesOn = this.draft.prompt.text.trim() !== "";
    this.#once = true;
    this.draft.check.again();
  }

  /** The one press: signs in where that is what is missing, else starts; pressed before the page knows whether it can, it goes once it does. */
  send(): void {
    if (this.starting) {
      return;
    }
    if (this.signedOut) {
      this.signIn();
      return;
    }
    if (this.#unknown) {
      this.#kept.value.goesOn = this.draft.prompt.text.trim() !== "";
      this.#once = true;
      return;
    }
    this.#start();
  }

  /** What the request starts with is still being read (the folders, the agent's own model, a sign-in just made): nothing is said to be missing meanwhile. */
  readonly #reading = $derived(
    this.folders === null || this.#naming || this.#settling
  );
  /** Whether it can start isn't known yet: what it starts with is being read, or the hub hasn't answered for this start and nothing known stands in its way. */
  readonly #unknown = $derived.by(() => {
    const { answered, check, refusal } = this.draft;
    return this.#reading || !(answered || refusal || check.error);
  });
  /**
   * What becomes of a request pressed for, as things stand: it `goes`; it is
   * `held`, for the person to put right and press again; the hub left its
   * check `unanswered`, asked again in a moment; or it `waits` on what is
   * still being read. Just after a sign-in that is the account's models
   * too, which the hub says as a refusal for want of an account; pressed for
   * by hand, that refusal is the answer ({@link #once}).
   */
  readonly #verdict = $derived.by(
    (): "goes" | "held" | "unanswered" | "waits" => {
      const { check, checked, holds, refusal } = this.draft;
      if (this.signedOut) {
        return "held";
      }
      if (!this.ready || this.folders === null || this.#naming) {
        return "waits";
      }
      if (check.error) {
        return this.#once ? "held" : "unanswered";
      }
      if (check.pending || !checked) {
        return "waits";
      }
      if (holds.length === 0) {
        return "goes";
      }
      if (this.#settling) {
        return "waits";
      }
      return this.#once || (refusal && refusal.fix !== "accounts")
        ? "held"
        : "waits";
    }
  );
  /** What keeps a start back, said where the press is; null while nothing does, or while that is still being read. */
  readonly held = $derived.by((): string | null => {
    if (this.#reading || this.folders === null) {
      return null;
    }
    // None was read, and none was chosen by hand either.
    if (this.folders.length === 0 && !(this.folder || this.cloning)) {
      return firstRunWords.folders.unread(this.machineName);
    }
    // This screen offers no model: the refusal said for one that doesn't.
    return this.draft.refusal?.unpicked ?? this.draft.holds[0]?.words ?? null;
  });
  /** The request can't go now, for what {@link held} says. */
  readonly stuck = $derived.by(
    () => !this.#unknown && this.draft.holds.length > 0
  );

  #start(): void {
    if (this.draft.prompt.text.trim() === "" || this.draft.holds.length > 0) {
      return;
    }
    this.#kept.value.goesOn = false;
    this.#command = newId();
    spawning.shown = startSession(this.draft, spawning.shown, this.#command);
  }

  /** The app comes in under this screen on the conversation, and the screen goes once its words have left for it. */
  async #open(id: string, target: string): Promise<void> {
    if (this.#opened === target) {
      return;
    }
    this.#opened = target;
    firstRunLeaves();
    await tick();
    // Side by side: the message is drawn before its page has loaded whole.
    await Promise.all([
      goto(conversationHref(target, boardStore.instanceIndex)),
      travel(this.drawn, this.#command, () => {
        this.leaves = true;
      }),
    ]);
    dropStart(id);
    spawning.shown = null;
    this.#over();
    // The caret goes on where the words went, where that raises no keyboard.
    if (matchMedia("(pointer: fine)").matches) {
      document
        .querySelector<HTMLElement>(
          '[data-slot="composer-field"] [contenteditable="true"]'
        )
        ?.focus({ preventScroll: true });
    }
  }

  /** Past it with nothing started: the app as it stands. */
  skip(): void {
    detach(this.#signing?.leave() ?? Promise.resolve(), "leave");
    this.#over();
  }

  #over(): void {
    this.#words.discard();
    this.#kept.clear();
    firstRunOver();
  }
}
