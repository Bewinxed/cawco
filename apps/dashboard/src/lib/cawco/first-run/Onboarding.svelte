<script lang="ts">
  /**
   * A new hub's front door, in place of the app until something runs: one
   * screen, asking for the first thing that isn't settled. For most people
   * that is only the request itself: their agents and folders are found on
   * the computer, and typing and one press start the work. A sign-in, an
   * agent to install, or a computer to connect stand in front of it only
   * when they are missing, and the words written stay through each.
   *
   * Every screen is laid out alike: its one line at display size, what
   * answers it under that, what it will use along the foot, and the one act
   * at the foot's end. As the first session starts, the app comes in under
   * the page, which clears off it while the words travel into the
   * conversation as its first message (words-travel.ts).
   *
   * Caw comes in once, as the computer is met, onto the folder the work
   * goes to (first-run/FolderCards).
   */
  import { machineLabel } from "@cawco/core/machine-names";
  import { commonWords } from "@cawco/core/words/common";
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import cawcoIcon from "#lib/assets/brand/cawco-icon.png";
  import * as A from "#lib/components/ui/alert/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { IconArrowUpRight, IconClose, IconTick } from "#lib/icons.js";
  import { appear, crossIn, crossOut, fades } from "#lib/platform/arrives.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { keyboardRoom } from "#lib/platform/keyboard.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";
  import { DeviceFlow } from "../accounts/device.svelte";
  import { choiceLabel } from "../accounts/model.svelte";
  import { SigninFlow } from "../accounts/signin.svelte";
  import ConnectWindow from "../connect/ConnectWindow.svelte";
  import { connect } from "../connect/installs.svelte";
  import MonoWell from "../connect/MonoWell.svelte";
  import ErrorText from "../ErrorText.svelte";
  import { answerMachine } from "../hub-auth.svelte";
  import { firstRun, machineWelcomed } from "../stores/first-run.svelte";
  import AgentChips from "./AgentChips.svelte";
  import AgentInstall from "./AgentInstall.svelte";
  import FolderCards from "./FolderCards.svelte";
  import FolderSheet from "./FolderSheet.svelte";
  import Headline from "./Headline.svelte";
  import { Onboarding } from "./onboarding-flow.svelte";
  import { OtherFolder } from "./other-folder.svelte";
  import RequestField from "./RequestField.svelte";
  import SignInStep from "./SignInStep.svelte";
  import SignInWays from "./SignInWays.svelte";

  const primary = claimPrimary();
  const words = firstRunWords;
  const flow = new Onboarding();
  const other = new OtherFolder(flow);
  const { draft } = flow;
  const uid = $props.id();
  const titleId = `${uid}-title`;

  const step = $derived(flow.step);
  const signing = $derived(flow.signing);
  const account = $derived(signing ? choiceLabel(signing.way) : "");
  const empty = $derived(draft.prompt.text.trim() === "");

  /**
   * A sign-in stands over the request it is for: the same screen, its line
   * changed and the words where they were typed.
   */
  const asksSignIn = $derived(step === "sign-in");
  const screen = $derived(asksSignIn ? "ask" : step);
  /** The request waits on its sign-in, or on what follows it: nothing else is asked meanwhile. */
  const waits = $derived(flow.goesOn && !empty);

  /** Who signed in, as the line has room for: an address runs to any length. */
  const WHO = 36;
  const whoOf = (who: string | null): string | null =>
    who && who.length > WHO ? `${who.slice(0, WHO - 1)}…` : who;

  /** What the sign-in asks for now, as its line says it. */
  const signInTitle = $derived.by(() => {
    const said = words.signIn;
    if (!signing || flow.choosing) {
      return said.which(flow.agent?.name ?? "");
    }
    if (signing.approving) {
      return said.inTab(account);
    }
    const { flow: way } = signing;
    if (way instanceof SigninFlow) {
      if (way.phase === "opening") {
        return said.inTab(account);
      }
      return way.url ? said.paste(account) : said.closed(account);
    }
    if (way instanceof DeviceFlow) {
      if (way.phase === "starting") {
        return said.opening(account);
      }
      return way.phase === "waiting"
        ? said.enter(account)
        : said.closed(account);
    }
    return signing.way.agy ? said.geminiKey : said.key(account);
  });
  /** The computer that asks to join, by its name, else by what the hub knows it as. */
  const waitingName = $derived(
    flow.waiting
      ? machineLabel(flow.waiting.hostname ?? flow.waiting.machineId)
      : ""
  );
  const title = $derived.by(() => {
    switch (step) {
      case "reading":
        return "";
      case "machine":
        if (flow.waiting) {
          return words.machine.waiting(waitingName);
        }
        return flow.machine
          ? words.machine.offline(flow.machineName)
          : words.machine.none;
      case "agent":
        return words.install.title;
      case "sign-in":
        return signInTitle;
      case "ask":
        return flow.came
          ? words.signIn.done(whoOf(flow.came.who))
          : words.ask.title;
      default:
        return step satisfies never;
    }
  });

  /** The agent is signed in and has listed no model yet. */
  const unlisted = $derived(
    flow.ready && flow.held !== null && draft.refusal?.unlisted === true
  );
  /** The other way on, beside the act. */
  const beside = $derived.by(() => {
    if (flow.agentless) {
      return { label: words.ask.otherAgent, run: () => flow.otherAgent() };
    }
    return unlisted && !act.busy
      ? { label: words.signIn.another, run: () => flow.signIn() }
      : null;
  });

  /** What the request screen's act does now, and what it says while it does. */
  const act = $derived.by(() => {
    const { agent } = flow;
    const said = words.ask;
    if (flow.starting) {
      return { label: said.starting, busy: true };
    }
    if (agent?.state === "installing") {
      return { label: said.installing(agent.name), busy: true };
    }
    if (agent?.state === "failed" || agent?.state === "outdated") {
      return {
        label: said.mend(agent.state, agent.name),
        busy: false,
        run: () => flow.install(agent.kind),
      };
    }
    // The sign-in is done and its request waits on the hub's word: said before
    // anything the machine's last report still holds against the agent.
    if (flow.goesOn && agent) {
      return { label: said.readying(agent.name), busy: true };
    }
    if (flow.signedOut) {
      const { accountName } = flow;
      let label: string = said.signInAndStart;
      if (!accountName) {
        label = said.chooseAccount;
      } else if (empty) {
        label = said.signIn(accountName);
      }
      return {
        label,
        busy: false,
        run: () => flow.send(),
      };
    }
    // What the hub would refuse the start for, by what puts it right from
    // here; anything else (a folder) is put right on the screen as it is.
    if (flow.ready && flow.held && draft.check.error) {
      return {
        label: commonWords.tryAgain,
        reads: true,
        busy: draft.check.pending,
        run: () => flow.again(),
      };
    }
    // Signed in, its models still to come: nothing here is the person's to fix.
    if (unlisted) {
      return {
        label: commonWords.tryAgain,
        reads: true,
        busy: draft.check.pending,
        run: () => flow.again(),
      };
    }
    if (flow.ready && flow.held && draft.refusal?.fix === "accounts") {
      return {
        label: words.signIn.another,
        busy: false,
        run: () => flow.signIn(),
      };
    }
    if (
      flow.ready &&
      flow.held &&
      draft.refusal?.fix === "cli-tools" &&
      agent
    ) {
      return {
        label: said.mend("failed", agent.name),
        busy: false,
        run: () => flow.install(agent.kind),
      };
    }
    return {
      label: said.start,
      busy: false,
      off: empty || flow.stuck,
      run: () => flow.send(),
    };
  });
  /** Why the request can't go, or didn't: its line, over the act. */
  const problem = $derived.by(
    (): {
      title: string;
      body?: string;
      /** What to press, where the body doesn't say. */
      again?: string;
      /** An installer's own output. */
      lines?: string[];
    } | null => {
      const { refused: install } = flow;
      if (install && (step === "ask" || step === "agent")) {
        return {
          title: install.title,
          body: install.why,
          again: install.again,
        };
      }
      if (step !== "ask" || flow.starting) {
        return null;
      }
      if (flow.showing?.state === "failed") {
        return { title: words.ask.notStarted, body: flow.showing.error };
      }
      const { agent } = flow;
      if (agent?.state === "failed") {
        return {
          title: words.ask.notInstalled(agent.name, flow.machineName),
          lines: (agent.said ?? "").split("\n").filter((one) => one.trim()),
        };
      }
      if (agent?.said) {
        return { title: agent.said };
      }
      if (!flow.ready || flow.goesOn) {
        return null;
      }
      const { held } = flow;
      return held ? { title: held } : null;
    }
  );

  /**
   * The request is on its way: everything but its words has gone, and the
   * app comes in under them. A start that fails brings it all back.
   */
  const sent = $derived(flow.starting);
  /** Its sign-in is done and it goes by itself: the question is over already. */
  const goes = $derived(sent || (waits && step === "ask"));
  /** What a request on its way waits for, or is at. */
  const awaited = $derived.by(() => {
    const agent = flow.agent?.name ?? "";
    if (sent) {
      return words.ask.startingIn(agent, flow.place);
    }
    return flow.folders ? words.ask.readying(agent) : words.reading.folders;
  });
  /** The page's line, the one it had once the request is on its way: it goes as it was. */
  let last = "";
  const line = $derived.by(() => {
    if (!goes) {
      last = title;
    }
    return last;
  });
  const RESTS =
    "transition-opacity duration-(--duration-base) ease-out data-gone:opacity-0";

  /** The answer on its way: true lets it in. */
  let answering = $state<boolean | null>(null);
  let refused = $state("");
  async function answer(admit: boolean) {
    const { waiting } = flow;
    if (!waiting) {
      return;
    }
    answering = admit;
    refused = "";
    try {
      await answerMachine(waiting.machineId, admit);
    } catch (error) {
      refused = failureWords(error);
    } finally {
      answering = null;
    }
  }

  let field = $state<HTMLTextAreaElement | null>(null);
  $effect(() => {
    flow.drawn = field;
  });
  // The caret is in the request as its screen comes, where that raises no
  // keyboard over it: a phone's comes at the person's tap.
  $effect(() => {
    if (field && matchMedia("(pointer: fine)").matches) {
      field.focus({ preventScroll: true });
    }
  });
</script>

<svelte:head><title>CawCo</title></svelte:head>

<!-- Its ground's fade is said only as it leaves: until then the page's one
     transition is its foot's ride on the keyboard (design.css
     `data-safe-bottom`), which any other on it would replace. -->
<main
  aria-label={words.title}
  class="group/onboarding steps-in-page fixed inset-x-0 top-0 h-dvh z-(--layer-sheet) flex flex-col ground-here px-inset pt-host-top pb-safe-inset text-tx data-leaves:pointer-events-none data-leaves:bg-transparent data-leaves:transition-colors data-leaves:duration-(--duration-slow) data-leaves:ease-out desk:px-sections desk:pt-groups"
  data-keyboard-rides
  data-leaves={flow.leaves || undefined}
  data-safe-bottom
  data-slot="onboarding"
  out:fades={"--duration-slow"}
  {@attach keyboardRoom}
>
  <header
    class={["flex h-control-lg flex-none items-center justify-between", RESTS]}
    data-gone={flow.leaves || undefined}
  >
    <span class="flex items-center mark-inside">
      <img alt="" class="size-icon-20 rounded-xs" src={cawcoIcon} />
      <span class="wordmark">Caw&amp;Co</span>
    </span>
    {#if !sent}
      <!-- Its words end on the margin the cards and the act end on. -->
      <button
        class="hitbox pointer-coarse:hitbox:touch-area pressable relative rounded-xs text-tx-2 type-body transition-colors hover:text-tx"
        onclick={() => flow.skip()}
        type="button">{words.skip}</button
      >
    {/if}
  </header>

  <div class="relative flex min-h-0 flex-1 flex-col">
    {#key screen}
      <div
        class="flex min-h-0 flex-1 flex-col"
        data-step={screen}
        in:crossIn
        out:crossOut
        {...reflow()}
      >
        <section
          class="kit-edge-fade-block first-rows min-h-0 flex-auto gap-groups overflow-y-auto scroll-pb-groups fold-room-groups -mx-inset px-inset desk:-mx-sections desk:px-sections pt-first-top no-scrollbar group-data-leaves/onboarding:overflow-visible desk:pt-first-top-desk desk:gap-sections"
        >
          <div class={["first-line-room", RESTS]} data-gone={goes || undefined}>
            {#if step === "reading"}
              {@render reads(
                flow.machine
                  ? words.reading.agents(flow.machineName)
                  : words.reading.computers
              )}
            {:else}
              <Headline id={titleId} text={line} />
            {/if}
          </div>
          {#if screen === "ask"}
            <RequestField
              asked={!asksSignIn}
              busy={flow.starting}
              draft={draft.prompt}
              folder={flow.place}
              labelledby={titleId}
              onsend={() => {
                if (!(act.busy || act.off || asksSignIn)) {
                  act.run?.();
                }
              }}
              {waits}
              bind:ref={field}
            />
            {#if asksSignIn && flow.choosing}
              <SignInWays {flow} />
            {:else if asksSignIn && signing}
              <SignInStep labelledby={titleId} {signing} {waits} />
            {:else if goes}
              <div class={RESTS} data-gone={flow.leaves || undefined}>
                <p
                  class="mark-line m-0 flex items-center gap-items text-tx-2 type-body motion-safe:animate-ns-sec"
                  role="status"
                >
                  <!-- The agent at work on its start, or a wait before it. -->
                  {#if sent}<LiveDot />{:else}<Spinner
                      aria-hidden="true"
                    />{/if}
                  <span>{awaited}</span>
                </p>
              </div>
            {/if}
            {@render failure()}
          {:else if step === "agent"}
            {@render failure()}
            <AgentInstall {flow} />
          {:else if step === "machine"}
            <div class="flex max-w-136 flex-col items-start gap-groups">
              {#if flow.waiting}
                <p class="m-0 text-pretty text-tx-2 type-body">
                  {words.machine.waitingLine(flow.waiting.address)}
                </p>
                <!-- A permission: its two answers are peers, at the row's two ends. -->
                <div
                  class="flex w-full items-center justify-between gap-groups"
                >
                  <Button
                    aria-label="{words.machine.approve} {waitingName}"
                    answer="approve"
                    class="min-w-40"
                    disabled={answering === false}
                    failed={refused !== ""}
                    icon={IconTick}
                    label={words.machine.approve}
                    onclick={() => answer(true)}
                    pending={answering === true}
                    pendingLabel={words.machine.approving}
                    size="lg"
                    variant="neutral"
                  />
                  <Button
                    aria-label="{words.machine.deny} {waitingName}"
                    answer="deny"
                    class="min-w-40"
                    disabled={answering === true}
                    failed={refused !== ""}
                    icon={IconClose}
                    label={words.machine.deny}
                    onclick={() => answer(false)}
                    pending={answering === false}
                    pendingLabel={words.machine.denying}
                    size="lg"
                    variant="neutral"
                  />
                </div>
                {#if refused}
                  <ErrorText
                    message={refused}
                    title={words.machine.notAnswered}
                  />
                {/if}
              {:else if flow.machine}
                <p class="m-0 text-pretty text-tx-2 type-body">
                  {words.machine.offlineLine}
                </p>
                <div class="w-full">
                  <MonoWell
                    copy={words.machine.command}
                    copyLabel={words.machine.copy}
                    label={words.machine.commandLabel}
                    lines={[words.machine.command]}
                  />
                </div>
              {:else}
                <p class="m-0 text-pretty text-tx-2 type-body">
                  {words.machine.noneLine}
                </p>
                <Button
                  aria-haspopup="dialog"
                  label={words.machine.connect}
                  onclick={(
                    event: MouseEvent & { currentTarget: HTMLElement }
                  ) => connect.openNew(event.currentTarget, "ssh")}
                  {primary}
                  size="lg"
                />
              {/if}
            </div>
          {/if}
        </section>

        {#if screen === "ask" && !flow.choosing}
          <section
            class={[
              "@container flex-none max-desk:motion-safe:animate-first-yields",
              // To the page's edges and back, as its cards run past them:
              // cut as it yields, it is cut there.
              "max-desk:-mx-inset max-desk:px-inset",
              // A phone's keyboard leaves room for the words and the act
              // alone; one raised from the last card's own popover (a
              // tablet's) leaves what the popover hangs from.
              !other.open &&
                "max-desk:group-data-on-keyboard/onboarding:hidden",
              // So does a code to paste or a key to type.
              asksSignIn && !signing?.approving && "max-desk:hidden",
              RESTS,
            ]}
            data-flip
            data-flip-enter="own"
            data-gone={goes || undefined}
            inert={goes}
          >
            <h2 class="m-0 text-tx-2 type-label">
              {words.folders.title(flow.machineName)}
            </h2>
            <FolderCards
              arrives={firstRun.welcomeOwed}
              {flow}
              {other}
              onarrived={() => {
                if (firstRun.welcomeOwed) {
                  machineWelcomed();
                }
              }}
            >
              {#snippet reading()}
                {@render reads(words.reading.folders)}
              {/snippet}
            </FolderCards>
          </section>
        {/if}

        <footer
          data-gone={goes || undefined}
          inert={goes}
          class="transition-opacity duration-(--duration-base) ease-out data-gone:opacity-0 flex flex-none flex-col gap-groups pt-groups desk:pb-groups"
        >
          <div
            class="flex min-h-control-lg items-center justify-between gap-groups max-desk:flex-col max-desk:items-stretch"
          >
            {#if step === "sign-in"}
              {@render signInFoot()}
            {:else if step === "ask" && !waits}
              <AgentChips {flow} />
              {#if flow.asksItsOwn && !act.busy && flow.agent}
                <!-- Said before the press: the sign-in's own page covers this one after it. -->
                <p
                  class="m-0 min-w-0 text-pretty text-tx-2 type-body desk:ms-auto desk:text-end"
                  id="{uid}-own"
                >
                  {words.ask.ownSignIn(flow.agent.name)}
                </p>
              {/if}
              <!-- What ends on the act is never its own (an install, a wait): it draws no check. -->
              <div
                class="flex flex-none items-center gap-items max-desk:flex-col max-desk:items-stretch"
              >
                {#if beside}
                  <Button
                    class="flex-none"
                    label={beside.label}
                    onclick={beside.run}
                    size="lg"
                    variant="neutral"
                  />
                {/if}
                <TryAgain
                  reads={act.reads}
                  said={null}
                  aria-describedby={flow.asksItsOwn ? `${uid}-own` : undefined}
                  class="flex-none"
                  disabled={act.off || !act.run}
                  failed={!act.busy}
                  label={act.label}
                  onclick={() => act.run?.()}
                  pending={act.busy}
                  pendingLabel={act.label}
                  {primary}
                  size="lg"
                />
              </div>
            {/if}
          </div>
        </footer>
      </div>
    {/key}
  </div>
</main>
<ConnectWindow />
<FolderSheet {other} />

<!-- What is being read, after a moment: most reads are over before it is worth a word. -->
{#snippet reads(what: string)}
  <p
    class="mark-line m-0 flex items-center gap-items text-tx-2 type-body motion-safe:animate-ns-sec"
    role="status"
    style:--delay="var(--duration-slow)"
  >
    <Spinner aria-hidden="true" />
    <span>{what}</span>
  </p>
{/snippet}

{#snippet failure()}
  {#if problem}
    <div class="max-w-measure" in:appear>
      <A.Alert variant="destructive">
        <A.AlertTitle>{problem.title}</A.AlertTitle>
        {#if problem.body}
          <A.AlertDescription>
            <p class="m-0">{problem.body}</p>
            {#if problem.again}
              <p class="m-0">{problem.again}</p>
            {/if}
          </A.AlertDescription>
        {:else if problem.lines?.length}
          <A.AlertDescription>
            <MonoWell
              copy={problem.lines.join("\n")}
              copyLabel={words.ask.copySaid}
              label={words.ask.installerSaid}
              lines={problem.lines}
              rows={Math.min(problem.lines.length, 3)}
              whole
            />
          </A.AlertDescription>
        {/if}
      </A.Alert>
    </div>
  {/if}
{/snippet}

{#snippet signInFoot()}
  <div class="flex min-w-0 items-center gap-items max-desk:order-1">
    <Button
      label={words.back}
      onclick={() => flow.back()}
      size="lg"
      variant="neutral"
    />
    {#if !flow.choosing}
      <Button
        label={words.signIn.another}
        onclick={() => flow.otherWays()}
        size="lg"
        variant="ghost"
      />
    {/if}
  </div>
  <!-- While it is approved on the provider's page, there is nothing to press here. -->
  {#if signing && !flow.choosing && !signing.approving}
    {const way = $derived(signing.flow)}
    {#if way instanceof SigninFlow}
      {#if way.url}
        <Button
          class="flex-none"
          disabled={way.code.trim() === ""}
          failed={way.problem !== null}
          label={words.signIn.act}
          onclick={() => way.done()}
          pending={way.phase === "checking"}
          pendingLabel={words.signIn.checking}
          {primary}
          size="lg"
        />
      {:else}
        <Button
          class="flex-none"
          icon={IconArrowUpRight}
          failed={way.problem !== null}
          label={words.signIn.open}
          onclick={() => way.open()}
          pending={way.phase === "opening"}
          {primary}
          size="lg"
        />
      {/if}
    {:else if way instanceof DeviceFlow}
      {#if way.phase === "waiting"}
        <Button
          class="flex-none"
          href={way.url ?? undefined}
          icon={IconArrowUpRight}
          label={words.signIn.open}
          {primary}
          rel="noopener noreferrer"
          size="lg"
          target="_blank"
        />
      {:else}
        <Button
          class="flex-none"
          icon={way.here ? IconArrowUpRight : undefined}
          failed={way.problem !== null}
          label={way.here ? words.signIn.open : words.signIn.newCode}
          onclick={() => way.start()}
          pending={way.phase === "starting"}
          {primary}
          size="lg"
        />
      {/if}
    {:else}
      <Button
        class="flex-none"
        disabled={signing.key.trim() === ""}
        failed={signing.problem !== null}
        label={words.signIn.act}
        onclick={() => signing.sendKey()}
        pending={signing.sending}
        pendingLabel={words.signIn.saving}
        {primary}
        size="lg"
      />
    {/if}
  {/if}
{/snippet}
