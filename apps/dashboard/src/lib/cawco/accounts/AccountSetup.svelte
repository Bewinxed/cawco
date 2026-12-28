<script lang="ts">
  import {
    type Account,
    type AccountJoined,
    CHATGPT_PROVIDER,
    CLAUDE_PROVIDER,
    choiceKey,
    DEFAULT_AT_LIMIT,
    defaultRouting,
    type ProviderChoice,
    routesOnePlan,
    type StrategyChoice,
  } from "@cawco/core/accounts";
  import type { AccountHue } from "@cawco/core/accounts/kinds";
  import { detach } from "@cawco/core/detach";
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import { harnessName } from "@cawco/core/harness/kinds";
  import { signsInApart } from "@cawco/core/harness/traits";
  import { accountsWords } from "@cawco/core/words/accounts";
  import { configureWords } from "@cawco/core/words/configure";
  import { onMount, untrack } from "svelte";
  import { z } from "zod";
  import SectionFrame from "#lib/cawco/config/SectionFrame.svelte";
  import StickyFoot from "#lib/cawco/config/StickyFoot.svelte";
  import {
    AtLimitSchema,
    StrategyChoiceSchema,
  } from "#lib/cawco/stored-shapes.js";
  import {
    accountsStore,
    createAccount,
    deleteAccount,
    patchAccount,
    putRouting,
  } from "#lib/cawco/stores/accounts.svelte.js";
  import { boardStore } from "#lib/cawco/stores/board.svelte.js";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  /**
   * Adding an account, in steps beside a rail of them. Provider first: the
   * picker's rows (a provider and how it signs in), and choosing one moves
   * on, its tile flying to the Sign in step's while the other rows leave.
   * Sign in follows the row's kind: Claude Code's own login with a pasted
   * code, a device code entered on any device, or a key sent to the
   * machines. Then Name it. A provider's second account goes on to how the
   * two share the work: your sessions, delegates, and, where CawCo reads the
   * provider's limits, what a session does at its limit.
   *
   * The account itself is made by its first sign-in (a link, a code, a key),
   * so its email is known and becomes its name. Each step's box takes the
   * next step's height (morph) while the step rises into it. Cancel takes
   * back an account no machine signed in.
   *
   * A sign-in that comes out as an account the hub already has is joined
   * into it (hub `joinExisting`): the account made for it is gone, and the
   * setup carries on with the one it joined, said on the Sign in step, Name
   * it starting from that account's own name and colour.
   *
   * The setup outlives the page (DESIGN.md, The Work Outlives Its Surface
   * Rule). Its account keeps the step it stands at on the hub
   * (`setupStep`) until it is done, and the address names it
   * (`?account=`, or `?choice=` before it is made), so a reload opens the
   * same step; leaving it parks it on the account's row in the list
   * ("Setup not finished"), whose press opens it here again. Its sign-ins
   * are the shared flows (flows.svelte.ts): a link or code shown stays
   * shown, and a device code's wait goes on while the page is away.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconArrowUpRight,
    IconChevronRight,
    IconWarningTriangle,
  } from "#lib/icons.js";
  import { pinned, turns } from "#lib/platform/arrives.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { depart, land } from "#lib/platform/motion/share.svelte.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import HarnessBlock from "../HarnessBlock.svelte";
  import { harnessBlockOf } from "../harness-block.svelte";
  import { TabDraft } from "../tab-draft.svelte";
  import AccountName from "./AccountName.svelte";
  import AccountTile from "./AccountTile.svelte";
  import AtLimitBlock from "./AtLimitBlock.svelte";
  import DevicePanel from "./DevicePanel.svelte";
  import { DeviceFlow } from "./device.svelte";
  import {
    adoptFlows,
    codexFlow,
    codexKey,
    deviceFlow,
    dropFlow,
    flowKey,
    heldFlow,
    pasteFlow,
  } from "./flows.svelte";
  import GcpPlaceFields from "./GcpPlaceFields.svelte";
  import KeyPanel from "./KeyPanel.svelte";
  import {
    type AccountMachine,
    accountsOf,
    choiceLabel,
    choicesOf,
    codexState,
    harnessesOn,
    harnessWords,
    machineName,
    machineOnline,
    nameOf,
    nextHue,
    providerAtLimit,
    routingLine,
    signinState,
  } from "./model.svelte";
  import ProviderMark from "./ProviderMark.svelte";
  import SigninFor from "./SigninFor.svelte";
  import StrategyPicker from "./StrategyPicker.svelte";
  import Swatches from "./Swatches.svelte";
  import { SigninFlow } from "./signin.svelte";

  const primary = claimPrimary();

  const words = accountsWords.setup;

  // ── Provider ───────────────────────────────────────────────────────────
  const choices = $derived(choicesOf());
  const keyOf = (one: ProviderChoice) => choiceKey(one);
  /** The providers offered past which their list has a search field over it: up to here, one look reads them. */
  const SEARCHED_FROM = 8;
  let query = $state("");
  const shownChoices = $derived.by(() => {
    const asked = query.trim().toLowerCase();
    return asked
      ? choices.filter((one) => choiceLabel(one).toLowerCase().includes(asked))
      : choices;
  });
  /**
   * The rows in two groups, by how the account signs in: a sign-in (pasted
   * code or device code), or a key. Each row is named by its provider alone.
   */
  const pickGroups = $derived(
    [
      {
        id: "signin",
        label: words.pickSignin,
        rows: shownChoices.filter((one) => one.signin !== "api-key"),
      },
      {
        id: "keys",
        label: words.pickKeys,
        rows: shownChoices.filter((one) => one.signin === "api-key"),
      },
    ].filter((group) => group.rows.length > 0)
  );
  /** The machines that run any of a row's harnesses. */
  const runsOn = (harnesses: HarnessKind[]) =>
    boardStore.machines.filter((machine) =>
      machine.harnesses?.some((entry) =>
        harnesses.some((kind) => kind === entry.harness)
      )
    );

  /**
   * The setup this address names, left unfinished: its account (`?account=`,
   * still standing at a step on the hub), else the row picked before the
   * account was made (`?choice=`).
   */
  const resumed = untrack(() => {
    const id = page.url.searchParams.get("account");
    return (
      accountsStore.accounts?.accounts.find(
        (one) => one.id === id && one.setupStep !== undefined
      ) ?? null
    );
  });
  const picked = untrack(() => {
    const asked = resumed
      ? choiceKey({ ...resumed, agy: resumed.agy?.method })
      : page.url.searchParams.get("choice");
    return choicesOf().find((one) => keyOf(one) === asked) ?? null;
  });

  let choice = $state<ProviderChoice | null>(picked);
  /** The provider's one account, when this is its second: the setup goes on to routing. */
  let existing = $state<Account | null>(null);
  const provider = $derived(choice?.provider ?? null);
  /** ChatGPT, Antigravity: its sessions run on one plan (core `routesOnePlan`), and none moves at its limit. */
  const onePlan = $derived(provider !== null && routesOnePlan(provider));
  /** Whether its routing has an At the limit step: CawCo carries its sessions at a limit (core `AT_LIMIT_PROVIDERS`). */
  const atLimitStep = $derived(provider !== null && providerAtLimit(provider));
  /** A second account of its provider: not one whose sign-in joined the first. */
  const full = $derived.by(
    () => existing !== null && existing.id !== accountId
  );
  /** A step, as the rail names it (`words.steps`). */
  type Step = keyof typeof words.steps;
  const STEPS = $derived<Step[]>([
    "provider",
    "signIn",
    "nameIt",
    ...(full
      ? ([
          "yourSessions",
          "delegates",
          ...(atLimitStep ? (["atLimit"] as const) : []),
          "done",
        ] as const)
      : []),
  ]);
  const LAST = $derived(STEPS.length - 1);

  let step = $state(0);
  const at = $derived(STEPS[step]);
  /** Which way the last step went: 1 on, -1 back. */
  let toward = 1;

  // ── Sign in ────────────────────────────────────────────────────────────
  /** The account made for this setup by its first sign-in. */
  let createdId = $state<string | null>(resumed?.id ?? null);
  let creating: Promise<string> | null = null;
  /** The colour the account is made in: the first its provider's accounts don't wear. */
  let hue = $state<AccountHue>(resumed?.hue ?? "orange");
  /**
   * An Antigravity method that runs in a Google Cloud project and location
   * (Gemini Enterprise, Agent Platform): asked before the account is made,
   * kept with it for good (core `Account.agy`).
   */
  const needsPlace = $derived(
    choice?.agy === "oauth-business" || choice?.agy === "agent-platform"
  );
  let gcpProject = $state(resumed?.agy?.gcp?.project ?? "");
  let gcpLocation = $state(resumed?.agy?.gcp?.location ?? "");
  const placeGiven = $derived(
    !needsPlace || (gcpProject.trim() !== "" && gcpLocation.trim() !== "")
  );
  /** Where the flows of this setup's sign-ins are kept: its account, or the row picked before it. */
  const root = $derived(createdId ?? `new:${choice ? keyOf(choice) : "none"}`);

  /** The account's id, making it first: it is made by its first sign-in. */
  function ensureAccount(): Promise<string> {
    if (accountId) {
      return Promise.resolve(accountId);
    }
    const row = choice;
    if (!row) {
      return Promise.reject(new Error(words.chooseFirst));
    }
    const place = needsPlace
      ? { project: gcpProject.trim(), location: gcpLocation.trim() }
      : undefined;
    creating ??= createAccount({
      provider: row.provider,
      kind: row.kind,
      hue,
      setupStep: "signIn",
      ...(row.agy
        ? { agy: { method: row.agy, ...(place ? { gcp: place } : {}) } }
        : {}),
    }).then(
      (made) => {
        adoptFlows(`new:${keyOf(row)}`, made.id);
        savedStep = "signIn";
        createdId = made.id;
        return made.id;
      },
      (error) => {
        creating = null;
        throw error;
      }
    );
    return creating;
  }

  const machines = $derived(choice ? runsOn(choice.harnesses) : []);
  const flowOn = (machineId: string) => heldFlow(flowKey(root, machineId));
  const pasteOn = (machineId: string) => {
    const flow = flowOn(machineId);
    return flow instanceof SigninFlow ? flow : undefined;
  };
  const deviceOn = (machineId: string) => {
    const flow = flowOn(machineId);
    return flow instanceof DeviceFlow ? flow : undefined;
  };
  /** Each machine's sign-in flow, as far as one is made. */
  const flows = $derived(
    machines.flatMap((machine) =>
      [flowOn(machine.machineId), codexOn(machine.machineId)].filter(
        (flow) => flow !== undefined
      )
    )
  );
  /** The account the hub already had that a key sent here came out as (KeyPanel). */
  let keyJoined = $state<AccountJoined | null>(null);
  /** The account the hub already had that a sign-in here came out as. */
  const joined = $derived(
    keyJoined ?? flows.find((flow) => flow.joined)?.joined ?? null
  );
  /** The account being added: the one its sign-in joined, else the one made for it. */
  const accountId = $derived(joined?.accountId ?? createdId);
  const account = $derived(
    accountsStore.accounts?.accounts.find((one) => one.id === accountId) ?? null
  );
  /**
   * The machine's sign-in under this setup, made when there is none. Made
   * by the press that starts it (a row with none yet draws idle), and by a
   * setup taken up again for each sign-in the hub kept for its account;
   * never by an effect.
   */
  const pasteFor = (machineId: string): SigninFlow =>
    pasteFlow(flowKey(root, machineId), ensureAccount, machineId, createdId);
  const deviceFor = (machineId: string): DeviceFlow =>
    deviceFlow(flowKey(root, machineId), ensureAccount, machineId, createdId);

  /**
   * A ChatGPT account signs in twice where Codex runs: its own sign-in for
   * pi and OpenCode, and Codex's own into its Codex home, each a row of its
   * own (the owner's pick "A row per sign-in", 2026-11-17).
   */
  const chatgpt = $derived(
    choice !== null &&
      choice !== undefined &&
      choice.provider === CHATGPT_PROVIDER
  );
  /** What each of a machine's rows signs in for: its own sign-in's harnesses, and Codex's. */
  const rowsOn = (machine: AccountMachine) => {
    const all = choice ? harnessesOn(machine, choice.provider) : [];
    const codex = chatgpt && all.some(signsInApart);
    return {
      codex,
      others: codex ? all.filter((one) => !signsInApart(one)) : all,
    };
  };
  const codexOn = (machineId: string): DeviceFlow | undefined => {
    const flow = heldFlow(codexKey(root, machineId));
    return flow instanceof DeviceFlow ? flow : undefined;
  };
  const codexFor = (machineId: string): DeviceFlow =>
    codexFlow(ensureAccount, root, machineId);
  const codexDoneOn = (machineId: string) =>
    (accountId !== null && codexState(accountId, machineId) === "signed-in") ||
    codexOn(machineId)?.phase === "signed-in";

  /** A setup taken up again shows each link or code the hub kept for its account. */
  function takeUpPending() {
    const id = createdId;
    const kind = choice?.signin;
    for (const one of accountsStore.accounts?.pending ?? []) {
      if (id === null || one.accountId !== id) {
        continue;
      }
      if (one.codex) {
        codexFor(one.machineId);
      } else if (kind === "paste-code") {
        pasteFor(one.machineId);
      } else if (kind === "device-code") {
        deviceFor(one.machineId);
      }
    }
  }
  takeUpPending();
  /** This setup's flows let go: another row was picked, or it was cancelled. */
  function dropFlows() {
    for (const machine of machines) {
      dropFlow(flowKey(root, machine.machineId));
      dropFlow(codexKey(root, machine.machineId));
    }
  }

  const signins = $derived(accountsStore.accounts?.signins ?? []);
  const stateOn = (machineId: string) =>
    accountId ? signinState(signins, accountId, machineId) : "signed-out";
  const doneOn = (machineId: string) =>
    stateOn(machineId) === "signed-in" ||
    flowOn(machineId)?.phase === "signed-in";
  const signedIn = $derived(
    machines.filter((machine) => doneOn(machine.machineId)).length +
      machines.filter(
        (machine) => rowsOn(machine).codex && codexDoneOn(machine.machineId)
      ).length
  );
  const email = $derived(
    account?.email ??
      flows.find((flow) => flow.phase === "signed-in")?.email ??
      null
  );

  // ── Name it ────────────────────────────────────────────────────────────
  let nickname = $state("");
  const shown = $derived({
    id: accountId ?? "new",
    email,
    identity: account?.identity ?? null,
    label: nickname.trim() || null,
    kind: choice?.kind,
    provider: provider ?? "",
  });

  // ── Routing (a provider's second account) ──────────────────────────────
  // The provider's defaults (core `defaultRouting`), taken when a row is chosen.
  let yours = $state<StrategyChoice>({ strategy: "pinned" });
  let delegates = $state<StrategyChoice>({ strategy: "fill-first" });
  let atLimit = $state(structuredClone(DEFAULT_AT_LIMIT));
  /** Both accounts, the one there was first; the new one goes last. */
  const pair = $derived<[Account, Account] | null>(
    full && existing && account ? [existing, account] : null
  );
  /** Fill-first order as dragged here; until then, the one there was first. */
  let dragged = $state<string[] | null>(null);
  const order = $derived(dragged ?? (pair ? pair.map((one) => one.id) : []));

  // ── Moving through ─────────────────────────────────────────────────────
  let busy = $state(false);
  let refused = $state<string | null>(null);

  // ── Kept through a reload ──────────────────────────────────────────────
  /** The step the hub last kept for the account (`setupStep`). */
  let savedStep: string | null = resumed?.setupStep ?? null;
  /**
   * What the steps after Sign in hold before they are saved, kept in this
   * tab for the account they are for: the nickname, and a second account's
   * routing as picked and dragged.
   */
  const kept = new TabDraft(
    "cawco:account-setup",
    z.object({
      accountId: z.string().nullable(),
      nickname: z.string(),
      yours: StrategyChoiceSchema.nullable(),
      delegates: StrategyChoiceSchema.nullable(),
      atLimit: AtLimitSchema.nullable(),
      dragged: z.array(z.string()).nullable(),
    }),
    () => ({
      accountId: null,
      nickname: "",
      yours: null,
      delegates: null,
      atLimit: null,
      dragged: null,
    })
  );
  onMount(() => kept.keep());

  // A setup taken up again stands where it was left: its row, its account's
  // colour and name, the routing it was given, at the step the hub kept.
  if (resumed && picked) {
    const theirs = accountsOf(picked.provider).filter(
      (one) => one.id !== resumed.id
    );
    const other = theirs.length === 1 ? (theirs[0] ?? null) : null;
    existing = other;
    const defaults = defaultRouting(picked.provider);
    const held = kept.value.accountId === resumed.id ? kept.value : null;
    yours =
      held?.yours ??
      (defaults.yours.strategy === "pinned"
        ? { strategy: "pinned", pinnedAccountId: other?.id }
        : { ...defaults.yours });
    delegates = held?.delegates ?? { ...defaults.delegates };
    atLimit = held?.atLimit ?? structuredClone(DEFAULT_AT_LIMIT);
    dragged = held?.dragged ?? null;
    nickname = held?.nickname ?? resumed.label ?? "";
    step = Math.max(
      1,
      untrack(() => STEPS.indexOf(resumed.setupStep ?? "signIn"))
    );
  } else if (picked) {
    hue = nextHue(accountsOf(picked.provider));
    step = 1;
  }

  $effect(() => {
    if (accountId) {
      Object.assign(kept.value, {
        accountId,
        nickname,
        yours: $state.snapshot(yours),
        delegates: $state.snapshot(delegates),
        atLimit: $state.snapshot(atLimit),
        dragged: $state.snapshot(dragged),
      });
    }
  });

  /** The address that names this setup: its account, else the row picked, else none. */
  const named = $derived.by(() => {
    if (accountId) {
      return `?account=${encodeURIComponent(accountId)}`;
    }
    return choice ? `?choice=${encodeURIComponent(keyOf(choice))}` : "";
  });
  /** The address last written, so each change of `named` is written once. */
  let written = untrack(() => page.url.search);

  // The address names the setup, so a reload opens it again. It follows the
  // setup alone: the router's own state is read untracked, since writing the
  // address moves it.
  $effect(() => {
    const search = named;
    if (search === written) {
      return;
    }
    written = search;
    untrack(() => {
      detach(
        goto(`${page.url.pathname}${search}`, {
          shallow: true,
          replace: true,
          state: page.state,
        }),
        "goto"
      );
    });
  });

  // The hub keeps the step it stands at, for the account's row to offer
  // the setup back.
  $effect(() => {
    const id = accountId;
    const now = at;
    if (!id || now === undefined || now === "provider" || now === savedStep) {
      return;
    }
    savedStep = now;
    patchAccount(id, { setupStep: now }).catch((error: unknown) => {
      refused = failureWords(error);
    });
  });

  const canGo = $derived(
    at === "provider" ? false : at !== "signIn" || signedIn > 0
  );
  /** Gemini Enterprise: Google sends the browser back to the machine, so the address it lands on is pasted, not a code. */
  const address = $derived(choice?.agy === "oauth-business");
  /**
   * No machine signed in yet: the step's act is a machine's sign-in (the
   * acting machine's row, `actingMachine`, or the key's Send key, KeyPanel),
   * and Continue, which cannot be taken until one is in, stands as the
   * neutral.
   */
  const signingIn = $derived(at === "signIn" && signedIn === 0);
  /**
   * The machine whose sign-in is the step's act while none is signed in:
   * the first online one not done. Every machine's row carries the same act
   * (its panel's, or its pasted code's Done), and this row's alone holds
   * the primary.
   */
  const actingMachine = $derived(
    signingIn
      ? (machines.find(
          (machine) => machineOnline(machine) && !doneOn(machine.machineId)
        )?.machineId ?? null)
      : null
  );
  /** A key not yet on any machine: Send key is the step's one primary, not Continue. */
  const keyFirst = $derived(
    at === "signIn" && choice?.signin === "api-key" && signedIn === 0
  );
  const nextLabel = $derived.by(() => {
    if (step === LAST && full) {
      return words.openAccounts;
    }
    return step === LAST ? words.save : words.next;
  });

  /**
   * A row chosen: its tile takes off for the Sign in step's, and the setup
   * moves on. Another row than the one an unsigned account was made for
   * takes that account back first.
   */
  async function choose(row: ProviderChoice, tile: HTMLElement | null) {
    if (busy) {
      return;
    }
    if (choice && keyOf(choice) !== keyOf(row) && createdId) {
      busy = true;
      try {
        await deleteAccount(createdId);
      } catch (error) {
        refused = failureWords(error);
        busy = false;
        return;
      }
      busy = false;
      dropFlows();
      createdId = null;
      creating = null;
      savedStep = null;
      keyJoined = null;
    }
    const theirs = accountsOf(row.provider).filter(
      (one) => one.id !== createdId
    );
    existing = theirs.length === 1 ? theirs[0] : null;
    // Its defaults: a pin goes to the account there was.
    const defaults = defaultRouting(row.provider);
    yours =
      defaults.yours.strategy === "pinned"
        ? { strategy: "pinned", pinnedAccountId: existing?.id }
        : { ...defaults.yours };
    delegates = { ...defaults.delegates };
    if (!createdId) {
      hue = nextHue(theirs);
    }
    choice = row;
    if (tile) {
      tile.dataset.share = `provider:${keyOf(row)}`;
      depart(tile);
    }
    refused = null;
    toward = 1;
    step = 1;
  }

  async function next() {
    if (busy || !canGo) {
      return;
    }
    refused = null;
    busy = true;
    try {
      if (at === "nameIt" && accountId) {
        await patchAccount(accountId, {
          label: nickname.trim() || null,
          hue,
        });
      }
      const lastRouting: Step = atLimitStep ? "atLimit" : "delegates";
      if (at === lastRouting && full && provider) {
        await putRouting(provider, {
          yours: $state.snapshot(yours),
          delegates: $state.snapshot(delegates),
          atLimit: $state.snapshot(atLimit),
        });
        await saveOrder();
      }
      // Done: the account's row no longer offers this setup back.
      if (step === LAST && accountId) {
        await patchAccount(accountId, { setupStep: null });
        kept.clear();
      }
    } catch (error) {
      refused = failureWords(error);
      busy = false;
      return;
    }
    busy = false;
    if (step === LAST) {
      await goto("/config/accounts");
      return;
    }
    // Joined into an account the hub had: Name it starts from its own name
    // and colour, so Continue with nothing typed keeps them.
    if (at === "signIn" && joined && account) {
      ({ hue } = account);
      nickname = account.label ?? "";
    }
    toward = 1;
    step += 1;
  }

  /** Each account whose place the drag changed takes it, from 0. */
  async function saveOrder() {
    for (const [place, id] of order.entries()) {
      const one = accountsStore.accounts?.accounts.find((a) => a.id === id);
      if (one && one.order !== place) {
        await patchAccount(id, { order: place });
      }
    }
  }

  function back() {
    if (step > 0 && !busy) {
      refused = null;
      toward = -1;
      step -= 1;
    }
  }

  /** Cancel takes back an account no machine signed in; one signed in, or joined, stays. */
  async function cancel() {
    busy = true;
    try {
      if (createdId && !joined && signedIn === 0) {
        await deleteAccount(createdId);
      } else if (accountId) {
        // Signed in somewhere, it stays, and its setup is over.
        await patchAccount(accountId, { setupStep: null });
      }
    } catch (error) {
      refused = failureWords(error);
      busy = false;
      return;
    }
    dropFlows();
    kept.clear();
    await goto("/config/accounts");
  }

  /** A step rises into its box as the box takes its height. */
  const stepIn = (node: HTMLElement) =>
    turns(node, { over: "--duration-slow", translate: `0 ${6 * toward}px` });
  /**
   * The provider rows leaving as one is chosen: pinned where they stood,
   * they fade over the exit's length while the chosen tile flies on. Every
   * other step hands over at once.
   */
  const stepOut = (node: HTMLElement) =>
    node.hasAttribute("data-picker") && toward === 1
      ? turns(node, { lift: pinned(node), over: "--duration-base" })
      : { duration: 0 };
</script>

<!-- A machine signed in to another account than the one being set up. -->
{#snippet someoneElse()}
  <IconWarningTriangle aria-hidden="true" class="size-icon-16" /><span
    >{words.someoneElse}</span
  >
{/snippet}

<SectionFrame section={{ label: words.title }}>
  {#snippet actions()}
    <Button
      disabled={busy}
      label={configureWords.cancel}
      onclick={cancel}
      variant="neutral"
    />
  {/snippet}

  <div data-slot="host" class="@container/setup min-w-0">
    <div
      class="grid grid-cols-(--setup-cols) items-box-start gap-groups @max-phone/setup:grid-cols-(--setup-cols-narrow)"
      style:--setup-cols="calc(var(--spacing) * 46) minmax(0, 1fr)"
      style:--setup-cols-narrow="minmax(0, 1fr)"
    >
      <ol
        aria-label={words.stepsLabel}
        class="sticky top-0 m-0 flex list-none flex-col gap-inside p-0 @max-phone/setup:static @max-phone/setup:flex-row @max-phone/setup:flex-wrap"
      >
        {#each STEPS as id, place (id)}
          <li
            data-account-setup-done={place < step || undefined}
            aria-current={place === step ? "step" : undefined}
            class="group mark-line flex min-h-control-md items-center gap-items rounded-sm px-inset type-label text-tx-2 transition-[background-color,color] duration-(--duration-base) ease-out @max-phone/setup:px-items data-account-setup-done:text-tx data-cur:bg-ui data-cur:not-data-account-setup-done:text-accent"
            data-cur={place === step || undefined}
          >
            <LiveDot
              data-box
              size="md"
              status={place < step ? "done" : "idle"}
              tone={place === step ? "accent" : undefined}
            />
            <span
              data-slot="name"
              class="@max-phone/setup:group-not-data-cur:sr-only"
              >{words.steps[id]}</span
            >
          </li>
        {/each}
      </ol>

      <div class="flex min-w-0 flex-col">
        <!-- The step stands on the page's own card, no well of its own
             (DESIGN.md, The Frame Recesses Rule). The box clips the steps'
             cross-slide, so it stands one step out, padded back in, and the
             rings of the controls at its edges stay whole. -->
        <div
          data-slot="step-box"
          class="relative -m-inside overflow-hidden fold-bleed"
          {@attach morph()}
        >
          {#key step}
            <div
              data-picker={at === "provider" || undefined}
              class="p-inside"
              in:stepIn
              out:stepOut
            >
              {#if at === "provider"}
                {@render pick()}
              {:else if at === "signIn"}
                {@render signIn()}
              {:else if at === "nameIt"}
                {@render nameIt()}
              {:else if at === "yourSessions" && pair}
                {@render strategy(words.steps.yourSessions, yours, (c) => {
                  yours = c;
                })}
              {:else if at === "delegates" && pair}
                {@render strategy(words.steps.delegates, delegates, (c) => {
                  delegates = c;
                })}
              {:else if at === "atLimit" && pair}
                <section class="flex min-w-0 flex-col">
                  <h2 class="type-title mb-groups text-balance text-tx">
                    {words.steps.atLimit}
                  </h2>
                  <AtLimitBlock
                    accounts={[pair[1], pair[0]]}
                    {onePlan}
                    terms={provider === CLAUDE_PROVIDER}
                    bind:atLimit
                  />
                </section>
              {:else if at === "done" && pair}
                {const line = $derived(routingLine(pair, { yours, delegates }))}
                <section class="flex min-w-0 flex-col">
                  <h2 class="type-title mb-groups text-balance text-tx">
                    {words.setUp(nameOf(pair[0]), nameOf(pair[1]))}
                  </h2>
                  <p data-slot="lead" class="text-pretty text-tx-2">
                    {atLimitStep && atLimit.move && !onePlan
                      ? words.withMoves(line)
                      : line}
                  </p>
                </section>
              {/if}
            </div>
          {/key}
        </div>
        {#if refused}
          <p
            data-slot="refused"
            class="type-meta mt-items text-danger animate-fade-in"
            role="alert"
          >
            {refused}
          </p>
        {/if}
        <!-- The step's commit row is the card's sticky foot at every width
             (StickyFoot), so Back and Continue stand in view however long
             the step runs, the step passing under the house fade. -->
        <StickyFoot data-slot="foot" onPadding>
          <ActRow
            likely={{
              disabled: !canGo,
              label: nextLabel,
              onclick: next,
              pending: busy,
              pendingLabel: configureWords.saving,
            }}
            other={{
              disabled: step === 0 || busy || (step === 1 && signedIn > 0),
              label: words.back,
              onclick: back,
            }}
            size="default"
            tone={signingIn ? "plain" : "prominent"}
          />
        </StickyFoot>
      </div>
    </div>
  </div>
</SectionFrame>

{#snippet pick()}
  <section class="flex min-w-0 flex-col">
    {#if choices.length > SEARCHED_FROM}
      <Input
        data-search
        aria-label={words.search}
        autocomplete="off"
        class="mb-groups"
        placeholder={words.search}
        spellcheck="false"
        type="search"
        bind:value={query}
      />
    {/if}
    {#each pickGroups as group (group.label)}
      <h3
        data-slot="ghead"
        class="type-label px-inset pt-inset pb-inside text-tx-2 first-of-type:pt-0"
        id="pick-{group.id}"
      >
        {group.label}
      </h3>
      {@render choiceRows(group.rows, group.id)}
    {:else}
      <p class="type-meta px-inset py-items text-tx-2">
        {words.noMatch(query.trim())}
      </p>
    {/each}
  </section>
{/snippet}

{#snippet choiceRows(rows: ProviderChoice[], group: string)}
  <ul
    data-slot="choices"
    aria-labelledby="pick-{group}"
    class="m-0 flex list-none flex-col p-0"
  >
    {#each rows as row (keyOf(row))}
      {const free = $derived(runsOn(row.harnesses).length > 0)}
      {const label = $derived(choiceLabel(row))}
      {#snippet button(props: Record<string, unknown>)}
        <button
          data-choice
          {...props}
          aria-disabled={free ? undefined : "true"}
          class="row-fill press-tint select-none mark-line grid min-h-control-lg w-full grid-cols-(--choice-cols) items-center gap-items pr-inset pl-inset text-start text-inherit aria-disabled:opacity-50 focus-inset"
          onclick={(event) => {
            if (free) {
              choose(
                row,
                event.currentTarget.querySelector<HTMLElement>(
                  '[data-slot="ptile"]'
                )
              );
            }
          }}
          style:--choice-cols={"var(--spacing-row-compact) minmax(0, 1fr) var(--spacing-icon-16)"}
          type="button"
        >
          <IconTile data-box data-slot="ptile"
            ><ProviderMark provider={row.provider} /></IconTile
          >
          <span
            data-slot="plabel"
            class="type-label min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx"
            >{label}</span
          >
          <span
            data-slot="chev"
            aria-hidden="true"
            class="flex text-tx-2"
            data-box><IconChevronRight class="size-icon-16" /></span
          >
        </button>
      {/snippet}
      <li class="[li+&]:border-t [li+&]:border-t-ui">
        {#if free}
          {@render button({})}
        {:else}
          <Tip
            label={words.noMachineRuns(
              row.harnesses.map((one) => harnessName(one))
            )}
          >
            {#snippet children(props)}
              {@render button(props)}
            {/snippet}
          </Tip>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet signIn()}
  <section class="flex min-w-0 flex-col">
    {#if choice}
      <h2
        class="mark-line type-title mb-groups flex items-center gap-items text-balance text-tx"
      >
        <IconTile
          data-box
          data-slot="ptile"
          {@attach land(() =>
            choice ? `provider:${keyOf(choice)}` : undefined
          )}><ProviderMark provider={choice.provider} /></IconTile
        >
        <span>{choiceLabel(choice)}</span>
      </h2>
    {/if}
    {#if joined || (signedIn > 0 && choice?.signin !== "device-code")}
      <Unfold
        ><div class="mb-groups">
          <Alert.Root data-slot="signed-as" role="status" variant="success">
            <Alert.Description>
              {#if joined}
                <span class="wrap-anywhere" data-slot="joined"
                  >{words.joined(
                    email ?? accountsWords.signin.theAccount
                  )}</span
                >
              {:else}
                <span class="wrap-anywhere" data-slot="signed-in"
                  >{accountsWords.signin.signedInAs}
                  <b class="font-medium"
                    >{email ?? accountsWords.signin.theAccount}</b
                  ></span
                >
              {/if}
            </Alert.Description>
          </Alert.Root>
        </div></Unfold
      >
    {/if}
    {#if needsPlace}
      <GcpPlaceFields
        locked={createdId !== null}
        bind:project={gcpProject}
        bind:location={gcpLocation}
      />
    {/if}
    {#if choice?.signin === "api-key"}
      <KeyPanel
        account={ensureAccount}
        connect={choice.agy !== undefined}
        keyless={choice.agy === "agent-platform"}
        {machines}
        onjoined={(one) => {
          keyJoined = one;
        }}
        primary={keyFirst}
        ready={placeGiven}
      />
    {:else}
      <ul
        data-slot="machines"
        class="m-0 flex list-none flex-col p-0"
        style:--mrow-areas={'"name controls st" ". problem problem"'}
        style:--mrow-areas-stack={'"name st" "controls controls" "problem problem"'}
        style:--mrow-cols={"calc(var(--spacing) * 37.5) minmax(0, 1fr) auto"}
        style:--mrow-cols-two="minmax(0, 1fr) auto"
      >
        {#each machines as machine (machine.machineId)}
          {const name = $derived(machineName(machine))}
          {const online = $derived(machineOnline(machine))}
          {const state = $derived(stateOn(machine.machineId))}
          {const done = $derived(doneOn(machine.machineId))}
          {const paste = $derived(pasteOn(machine.machineId))}
          {const device = $derived(deviceOn(machine.machineId))}
          {const block = $derived(
            choice?.signin === "paste-code" && choice.harnesses[0]
              ? harnessBlockOf(machine, choice.harnesses[0])
              : null
          )}
          {const rows = $derived(rowsOn(machine))}
          {#if choice?.signin === "device-code" && rows.others.length > 0}
            <li
              class="group grid grid-areas-(--mrow-areas) grid-cols-(--mrow-cols) items-center gap-x-items gap-y-inside border-t border-t-ui py-items @max-phone/setup:grid-areas-(--mrow-areas-stack) @max-phone/setup:grid-cols-(--mrow-cols-two) data-device:items-box-start"
              data-device
            >
              <span
                class="col-(--area) row-(--area) flex min-w-0 flex-col"
                style:--area="name"
                ><b
                  class="type-label min-w-0 truncate text-tx group-data-device:leading-control-sm"
                  >{name}</b
                >{#if rows.codex}<SigninFor
                    harnesses={rows.others}
                  />{/if}</span
              >
              <div
                data-slot="controls"
                class="col-(--area) row-(--area) flex min-w-0 flex-wrap items-center gap-x-items gap-y-items @max-phone/setup:pt-items"
                style:--area="controls"
              >
                <DevicePanel
                  flow={device}
                  machine={name}
                  {online}
                  primary={signingIn && machine.machineId === actingMachine
                    ? primary
                    : undefined}
                  start={() => deviceFor(machine.machineId).start()}
                />
              </div>
              <span
                class="mark-line col-(--area) row-(--area) flex items-center gap-items justify-self-box-end type-meta whitespace-nowrap text-tx-2 data-warn:text-caution"
                data-warn={state === "mismatch" || undefined}
                style:--area="st"
              >
                {#if !done && state === "mismatch"}
                  {@render someoneElse()}
                {:else if !online}
                  <span>{words.offline}</span>
                {/if}
              </span>
            </li>
          {/if}
          {#if choice?.signin === "device-code" && rows.codex}
            {const codex = $derived(codexOn(machine.machineId))}
            <!-- Codex's own sign-in, under the machine's first, named once. -->
            <li
              class="group grid grid-areas-(--mrow-areas) grid-cols-(--mrow-cols) items-center gap-x-items gap-y-inside py-items not-data-again:border-t not-data-again:border-t-ui @max-phone/setup:grid-areas-(--mrow-areas-stack) @max-phone/setup:grid-cols-(--mrow-cols-two) data-device:items-box-start"
              data-again={rows.others.length > 0 || undefined}
              data-device
            >
              <!-- With no machine's name it stands on the button's line, as that name does. -->
              <span
                class={[
                  "col-(--area) row-(--area) flex min-w-0 flex-col",
                  rows.others.length > 0 &&
                    "@phone/setup:min-h-control-sm @phone/setup:justify-center",
                ]}
                style:--area="name"
                ><b
                  class={[
                    "type-label min-w-0 truncate text-tx",
                    rows.others.length > 0 && "sr-only",
                  ]}>{name}</b
                ><SigninFor
                  harnesses={["codex"]}
                  leads={rows.others.length > 0}
                /></span
              >
              <div
                data-slot="controls"
                class="col-(--area) row-(--area) flex min-w-0 flex-wrap items-center gap-x-items gap-y-items @max-phone/setup:pt-items"
                style:--area="controls"
              >
                <DevicePanel
                  flow={codex}
                  machine={name}
                  {online}
                  primary={!signingIn ||
                  rows.others.length > 0 ||
                  machine.machineId !== actingMachine
                    ? undefined
                    : primary}
                  start={() => codexFor(machine.machineId).start()}
                />
              </div>
              <span
                class="mark-line col-(--area) row-(--area) flex items-center gap-items justify-self-box-end type-meta whitespace-nowrap text-tx-2 data-warn:text-caution"
                data-warn={codex?.phase === "mismatch" || undefined}
                style:--area="st"
              >
                {#if !online}
                  <span>{words.offline}</span>
                {/if}
              </span>
            </li>
          {/if}
          {#if choice?.signin !== "device-code"}
            <!-- One control per machine: Sign in opens Claude Code's link in
                 a new tab and opens the row onto the link, the paste field
                 and Done. Continue is how a machine is skipped. A row with
                 no sign-in made yet stands idle until Sign in makes it. -->
            {const asked = $derived(
              paste !== undefined &&
                (paste.phase !== "idle" || paste.url !== null)
            )}
            <li
              class="group grid grid-areas-(--mrow-areas) grid-cols-(--mrow-cols) items-center gap-x-items gap-y-inside border-t border-t-ui py-items @max-phone/setup:grid-areas-(--mrow-areas-stack) @max-phone/setup:grid-cols-(--mrow-cols-two) data-paste:grid-areas-(--mrow-areas-stack) data-paste:grid-cols-(--mrow-cols-two)"
              data-paste
            >
              <b
                class="col-(--area) row-(--area) type-label min-w-0 truncate text-tx group-data-device:leading-control-sm"
                style:--area="name">{name}</b
              >
              <span
                class="mark-line col-(--area) row-(--area) flex items-center gap-items justify-self-box-end type-meta whitespace-nowrap text-tx-2 data-ok:not-data-warn:text-success data-warn:text-caution"
                data-ok={done || undefined}
                data-warn={state === "mismatch" || undefined}
                style:--area="st"
              >
                {#if done}
                  <LiveDot status="done" /><span>{words.signedIn}</span>
                {:else if paste?.phase === "mismatch" || state === "mismatch"}
                  {@render someoneElse()}
                {:else if !online}
                  <span>{words.offline}</span>
                {:else if !(asked || block)}
                  <Button
                    data-box
                    disabled={!placeGiven}
                    label={words.signIn}
                    onclick={() => pasteFor(machine.machineId).open()}
                    size="sm"
                    variant="neutral"
                  />
                {/if}
              </span>
              {#if block && !done && online}
                <!-- No sign-in that can't succeed: why, and Update Claude
                     Code, in its place (HarnessBlock). -->
                <Unfold
                  class="col-(--area) row-(--area)"
                  style="--area: controls"
                  goesOut={false}
                  ><div
                    data-slot="controls"
                    class="min-w-0 group-data-paste:pt-items @max-phone/setup:pt-items"
                  >
                    <HarnessBlock
                      {block}
                      machineId={machine.machineId}
                      {online}
                    />
                  </div></Unfold
                >
              {:else if paste && asked && !done}
                <Unfold
                  class="col-(--area) row-(--area)"
                  style="--area: controls"
                  goesOut={false}
                  ><div
                    data-slot="controls"
                    class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-items group-data-paste:pt-items @max-phone/setup:pt-items"
                    style:--code-flex="1 1 calc(var(--spacing) * 35)"
                  >
                    {#if paste.url}
                      <Button
                        href={paste.url}
                        icon={IconArrowUpRight}
                        label={accountsWords.signin.openLink}
                        rel="noopener noreferrer"
                        target="_blank"
                        variant="neutral"
                      />
                    {:else}
                      <Button
                        disabled
                        icon={IconArrowUpRight}
                        label={accountsWords.signin.openLink}
                        pending={paste.phase === "opening"}
                        pendingLabel={accountsWords.signin.opening}
                        variant="neutral"
                      />
                    {/if}
                    {#if paste.waits}
                      <!-- The browser is on the machine: the approval comes back by itself. -->
                      <span
                        class="mark-line type-meta flex min-w-0 flex-1 items-center gap-items text-tx-2"
                        role="status"
                      >
                        <LiveDot status="needs" /><span
                          >{accountsWords.signin.approve}</span
                        >
                      </span>
                      <Button
                        href={paste.byCode ?? undefined}
                        label={accountsWords.signin.useCode}
                        onclick={() => paste.useCode()}
                        rel="noopener noreferrer"
                        target="_blank"
                        variant="ghost"
                      />
                    {:else}
                      <Input
                        data-account-setup-code
                        aria-invalid={paste.problem ? "true" : undefined}
                        aria-label={address
                          ? words.addressFor(name)
                          : words.codeFor(name)}
                        autocomplete="off"
                        flex="code"
                        measure="shrink"
                        disabled={paste.url === null}
                        onkeydown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            paste.done();
                          }
                        }}
                        placeholder={address
                          ? words.pasteAddress
                          : words.pasteCode}
                        spellcheck="false"
                        bind:value={paste.code}
                      />
                      <Button
                        primary={signingIn &&
                        machine.machineId === actingMachine
                          ? primary
                          : undefined}
                        disabled={paste.url === null ||
                          paste.code.trim() === ""}
                        failed={paste.problem !== null}
                        label={accountsWords.signin.done}
                        onclick={() => paste.done()}
                        pending={paste.phase === "checking"}
                        pendingLabel={accountsWords.signin.checking}
                      />
                    {/if}
                  </div></Unfold
                >
              {/if}
              {#if paste?.problem}
                <p
                  data-slot="row-problem"
                  class="col-(--area) row-(--area) type-meta text-danger animate-fade-in"
                  role="alert"
                  style:--area="problem"
                >
                  {paste.problem}
                </p>
              {:else if paste?.phase === "mismatch"}
                <p
                  data-slot="row-warn"
                  class="col-(--area) row-(--area) type-meta text-caution animate-fade-in"
                  role="alert"
                  style:--area="problem"
                >
                  {words.mismatch(name, paste.email)}
                </p>
              {/if}
            </li>
          {/if}
        {:else}
          <li class="type-meta border-t border-t-ui px-0 py-items text-tx-2">
            {words.none(harnessWords(choice?.provider ?? CLAUDE_PROVIDER))}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/snippet}

{#snippet nameIt()}
  <section class="flex min-w-0 flex-col">
    <h2 class="type-title mb-groups text-balance text-tx">
      {words.steps.nameIt}
    </h2>
    <div class="mb-groups flex min-w-0 flex-col items-start gap-items">
      <span data-slot="account-setup-label" class="type-label text-tx"
        >{words.howItShows}</span
      >
      <div class="flex max-w-90 min-w-0 items-center gap-items">
        <AccountTile {hue} provider={choice?.provider ?? ""} />
        <AccountName account={shown} />
      </div>
    </div>
    <div class="mb-groups flex min-w-0 flex-col items-start gap-inside">
      <label
        data-slot="account-setup-label"
        class="type-label text-tx"
        for="setup-nickname"
      >
        {words.nickname}
        <span class="font-normal text-tx-2">{words.optional}</span>
      </label>
      <Input
        autocomplete="off"
        class="max-w-70"
        id="setup-nickname"
        placeholder={words.nicknamePlaceholder}
        bind:value={nickname}
      />
    </div>
    <div class="mb-groups flex min-w-0 flex-col items-start gap-items">
      <span data-slot="account-setup-label" class="type-label text-tx"
        >{accountsWords.colour}</span
      >
      <Swatches bind:value={hue} />
    </div>
  </section>
{/snippet}

{#snippet strategy(
  heading: string,
  value: StrategyChoice,
  onchoice: (choice: StrategyChoice) => void
)}
  <section class="flex min-w-0 flex-col">
    <h2 class="type-title mb-groups text-balance text-tx">
      {heading}
    </h2>
    {#if pair}
      <StrategyPicker
        accounts={pair}
        choice={value}
        label={heading}
        {onchoice}
        onorder={(next) => {
          dragged = next;
        }}
        {order}
        provider={pair[0].provider}
      />
    {/if}
  </section>
{/snippet}
