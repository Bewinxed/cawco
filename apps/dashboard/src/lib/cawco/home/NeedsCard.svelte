<script lang="ts">
  /**
   * One thing waiting on the operator that no conversation holds, as a row
   * of Caw's panel (NeedsCaw): a project past its spend cap, a project's
   * task waiting on you (its review, or a failed attempt), which opens the
   * task with its deliverable and the way to act on it first, a fleet watch
   * notice, a sign-in that ended, a machine lost or waiting to join, a
   * pairing, a failed install, an offer, a tool to update, or an onboarding
   * step. A session's ask or an artifact's pick is its conversation's
   * (ConversationRow). Each row carries only what the person needs to pick
   * it: its project only when the lane spans several. Its mark leads; a
   * session's is its harness's, playing what the session is doing.
   *
   * An approved action is the same row with the call laid out under its
   * reason: when it runs (in this browser's zone), the connection and the
   * account it signs in as, the tool, and the exact arguments in a well that
   * scrolls. It is answered by the kit's pair (ActRow); Approve names the
   * arguments' hash the hub gave with them, so the hub runs the call shown
   * and refuses any other. One that failed says why (the hub's or the
   * service's words), and one whose call may or may not have happened says
   * so; Remove puts either away once you have read it.
   *
   * The stream relay's journey is the journey's own card (RelayJourney,
   * `row`), drawn whole in the row's place.
   *
   * HTTPS on the tailnet is an onboarding row of the same kind: one line and
   * its meta, then every step on the path in order, each with its control (Tailscale's
   * DNS page to open, its command to copy, the docs) and its own tick as the
   * hub finds it taken; once HTTPS is on, the row's tick with the https
   * dashboard to open.
   *
   */
  import { detach } from "@cawco/core/detach";
  import { isAboutWorkspace } from "@cawco/core/fleet-watch";
  import type { NeedsRowTask } from "@cawco/core/needs-rows";
  import type { WaitingOffer } from "@cawco/core/project-conversation";
  import type {
    TailnetHttps,
    TailnetHttpsTodo,
  } from "@cawco/core/tailnet-https";
  import { configurePage } from "@cawco/core/words/configure";
  import { connectWords } from "@cawco/core/words/connect";
  import { contactWords } from "@cawco/core/words/contact";
  import { watchWords } from "@cawco/core/words/fleet-watch";
  import { harnessRefusedWords } from "@cawco/core/words/harness";
  import { causeLine } from "@cawco/core/words/install";
  import { keptBothWords } from "@cawco/core/words/kept-both";
  import { lfsWords } from "@cawco/core/words/lfs";
  import { mcpWords } from "@cawco/core/words/mcp";
  import { offerWords } from "@cawco/core/words/offers";
  import { originTrustWords } from "@cawco/core/words/origin-trust";
  import { outsiderWords } from "@cawco/core/words/outsiders";
  import { pairingWords } from "@cawco/core/words/pairing";
  import { APPROVE, DENY, REMOVE } from "@cawco/core/words/permission-lines";
  import { tailnetWords } from "@cawco/core/words/tailnet";
  import { workWords } from "@cawco/core/words/work";
  import { workPlaceWords } from "@cawco/core/words/work-place";
  import RelayJourney from "#lib/cawco/relay/RelayJourney.svelte";
  import {
    actOnRelayCard,
    proveOnStart,
    stepsHere,
  } from "#lib/cawco/relay/relay.svelte.js";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import type { Fact } from "#lib/components/ui/facts/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconCheck,
    IconClose,
    IconDollar,
    IconExternal,
    IconFolder,
    IconKey,
    IconLock,
    IconSend,
    IconServer,
    IconTailnetHttps,
    IconTick,
  } from "#lib/icons.js";
  import { dueText, dueValue } from "#lib/platform/due-text.svelte.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { isTyping } from "#lib/utils/typing.js";
  import CopyBox from "../CopyBox.svelte";
  import ErrorText from "../ErrorText.svelte";
  import { askNewSession } from "../empty-asks";
  import { answerMachine, answerPairing } from "../hub-auth.svelte";
  import { markColour } from "../mark";
  import RowFault from "../RowFault.svelte";
  import SessionMark from "../SessionMark.svelte";
  import { sessionMarkOf } from "../session-status";
  import { waitSpan } from "../span";
  import {
    decideAction,
    dismissWatchNotice,
    giveUpStore,
    trustOrigin,
  } from "../stores/needs.svelte";
  import {
    answerDesignOffer,
    answerOutsider,
    dismissLfsRefusal,
  } from "../stores/offers.svelte";
  import { relayStore } from "../stores/relay.svelte";
  import { capLine } from "../usage";
  import DismissX from "./DismissX.svelte";
  import {
    machineName,
    type NeedsItem,
    type ProjectMarking,
  } from "./home-state.svelte";
  import NeedsMeta from "./NeedsMeta.svelte";
  import NeedsRow from "./NeedsRow.svelte";
  import { answersHere } from "./needs-answer.svelte";
  import PlaceNeeds from "./PlaceNeeds.svelte";
  import StepRow from "./StepRow.svelte";
  import ToolNeedsRow from "./ToolNeedsRow.svelte";

  let {
    item,
    stale,
    onchoose,
  }: {
    item: NeedsItem;
    stale: boolean;
    /** The row was chosen: it opens, and the panel closes. */
    onchoose: () => void;
  } = $props();

  // The relay's start ticked while its row stands: this screen proves it.
  $effect(() => {
    if (item.kind === "relay") {
      proveOnStart(item.journey);
    }
  });

  /** The panel's lane spans several projects: a row names its own. */
  const answersOf = answersHere();
  const answers = $derived(answersOf());

  /** Where a press on the row goes: its session, a setup page, a task; none for a row answered on itself. */
  const href = $derived(
    item.kind === "tailnet" ||
      item.kind === "relay" ||
      item.kind === "machine" ||
      (item.kind === "offer" && item.offer.kind === "place")
      ? undefined
      : item.href
  );
  /** The notice the row's ✕ puts away: one about a workspace or its files, which stands whatever its session does. */
  const dismissable = $derived(
    item.kind === "watch" && isAboutWorkspace(item.notice.cause)
      ? item.notice
      : null
  );
  /** A task's line: its review in `stage`, its failed attempt, or the two copies it asks about. */
  const taskWant = (reason: NeedsRowTask["waits"], stage: string): string => {
    switch (reason) {
      case "review":
        return `Review the draft: it waits on you in ${stage}`;
      case "failed":
        return "Its session failed: read why, then try again";
      case "clash":
        return keptBothWords.needsWant;
    }
  };

  /** What it asks for, in the words it is asked: its second line. */
  const want = $derived.by(() => {
    switch (item.kind) {
      case "watch":
        // Why, in the notice's words: its title is the row's own first line
        // when the board holds no row, and never said twice.
        return item.notice.body;
      case "tailnet":
        return item.done
          ? tailnetWords.done(item.tailnet.dashboard ?? "")
          : tailnetWords.lead;
      case "relay":
        return "";
      case "pairing":
        return pairingWords.asks(item.request.userCode);
      case "admission":
        return "Waits to join your fleet. Admitted, it runs sessions like your other machines.";
      case "install":
        return causeLine(item.install);
      case "mcp":
        return mcpWords.signInEnded(configurePage("mcp"));
      case "machine":
        return contactWords.lostLine(item.name, item.minutes, item.hub);
      case "task":
        return taskWant(item.reason, item.stage);
      case "action":
        if (item.action.state === "unknown") {
          return `This may or may not have happened. Check ${item.action.service}.`;
        }
        return item.action.state === "failed"
          ? `It failed. ${item.action.error ?? `${item.action.service} did not take it.`}`
          : item.action.reason;
      case "tool":
        return item.want;
      case "cap":
        return capLine(item.cap);
      case "offer":
        return offerLine(item.offer);
    }
    return "";
  });

  /** The row's second line, lean: a task in review says so. */
  const leanWant = $derived(
    item.kind === "task" && item.reason === "review" ? "Review the draft" : want
  );
  /** The row names its project only when the lane spans several. */
  const leanPlace = $derived(
    "project" in item && answers?.manyProjects && item.project
      ? item.project.name
      : null
  );

  /** An offer's line: what it asks, in the hub's words for its kind. */
  function offerLine(offer: WaitingOffer): string {
    switch (offer.kind) {
      case "design":
        return offerWords.designLine(
          new Intl.ListFormat("en", { type: "conjunction" }).format(
            offer.sources
          )
        );
      case "lfs-refused":
        return lfsWords.refusedLine(offer.endpoint, offer.foreign);
      case "outsider":
        return outsiderWords.line(offer.firstLine, offer.count);
      case "place":
        return workPlaceWords.line(
          offer.held,
          offer.held.machines.map(machineName)
        );
    }
  }

  /** An offer's answer on its way: its buttons hold until the hub answers, and the row leaves on its frame. */
  let offering = $state<"yes" | "no" | null>(null);
  async function answerOffer(yes: boolean) {
    if (item.kind !== "offer" || held || offering) {
      return;
    }
    const { offer } = item;
    offering = yes ? "yes" : "no";
    refusal = null;
    try {
      if (offer.kind === "design") {
        await answerDesignOffer(offer.projectId, yes ? "build" : "dismiss");
      } else if (offer.kind === "outsider") {
        await answerOutsider(
          offer.projectId,
          offer.itemId,
          yes ? "accept" : "decline"
        );
      } else if (offer.kind === "lfs-refused") {
        await dismissLfsRefusal(offer.projectId, offer.endpoint);
      }
    } catch (error) {
      refusal = failureWords(error);
    } finally {
      offering = null;
    }
  }

  /** An action's call, laid out: when, through what, the tool, and its arguments as JSON. */
  const call = $derived.by(() => {
    if (item.kind !== "action") {
      return null;
    }
    const { action } = item;
    let { args } = action;
    try {
      args = JSON.stringify(JSON.parse(action.args), null, 2);
    } catch {
      // The hub stores what it serialised; shown as stored if it ever is not JSON.
    }
    return {
      // Its words turn once, as its run falls due: drawn again then alone.
      when: dueValue((now) =>
        whenOf(action.state, action.runAt, action.startedAt, now)
      ),
      through: `${action.service} as ${action.account} on ${action.connection}`,
      tool: action.tool,
      args,
    };
  });

  /** "Tue 13 Oct, 09:00 BST", in this browser's zone: the operator's. */
  function stamp(at: number): string {
    return new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(at);
  }

  /** When the call runs, or (failed, unknown) when it was tried. */
  function whenOf(
    state: string,
    runAt: number | null,
    startedAt: number | null,
    now: number
  ): string {
    if (state === "unknown" || state === "failed") {
      return startedAt === null ? "Not tried" : `Tried ${stamp(startedAt)}`;
    }
    if (runAt === null) {
      return "As soon as you approve";
    }
    return runAt <= now
      ? `As soon as you approve (was due ${stamp(runAt)})`
      : stamp(runAt);
  }

  /** The hub's refusal of your last decision on an action, in its words. */
  let refusal = $state<string | null>(null);
  /** A decision on its way: both answers hold until the hub answers. */
  let deciding = $state(false);

  async function decide(decision: "approve" | "deny" | "checked") {
    if (item.kind !== "action" || held || deciding) {
      return;
    }
    deciding = true;
    refusal = null;
    try {
      await decideAction(item.action, decision);
    } catch (error) {
      refusal = failureWords(error);
    } finally {
      deciding = false;
    }
  }
  /** What the person says on a notice's own row, where it asks them something: that a store its deletions wait for is gone for good, or that a repository that changed is still their project. */
  const noticeAnswer = $derived.by(() => {
    if (item.kind !== "watch") {
      return;
    }
    const { id, machineId, origin, store } = item.notice;
    if (store) {
      return {
        aria: harnessRefusedWords.giveUpStoreLabel(
          store.root,
          machineName(machineId)
        ),
        label: harnessRefusedWords.giveUpStore,
        pending: harnessRefusedWords.givingUpStore,
        send: () => giveUpStore(id),
      };
    }
    return origin
      ? {
          aria: originTrustWords.confirmLabel(origin.origin),
          label: originTrustWords.confirm,
          pending: originTrustWords.confirming,
          send: () => trustOrigin(id),
        }
      : undefined;
  });
  /** That answer on its way. */
  let answering = $state(false);
  async function answerNotice(send: () => Promise<unknown>) {
    if (held || answering) {
      return;
    }
    answering = true;
    refusal = null;
    try {
      await send();
    } catch (error) {
      refusal = failureWords(error);
    } finally {
      answering = false;
    }
  }
  /** A watch notice's and a budget's last line: the kind, then where it is, each a fact of its own. */
  const meta = $derived.by((): readonly Fact[] => {
    switch (item.kind) {
      case "watch":
        return item.notice.origin ? [item.place] : ["Fleet watch", item.place];
      case "tailnet":
        return [tailnetWords.meta(item.tailnet.host)];
      case "relay":
        return [];
      case "pairing":
        return ["Pairing", item.place];
      case "admission":
        return ["Machine", item.machine.platform, item.place];
      case "mcp":
      case "machine":
      case "offer":
      case "tool":
        return [item.place];
      case "install":
        return [
          item.install.route === "ssh"
            ? connectWords.addMachineOver("over SSH")
            : connectWords.addMachineOver("by a command"),
        ];
      case "action":
      case "cap":
      case "task":
        break;
    }
    return ["Budget"];
  });

  /** Your answer to a pairing or a waiting machine, on its way, and the hub's refusal of it. */
  let admitting = $state<boolean | null>(null);
  async function admitOrDeny(approve: boolean) {
    if (
      !(item.kind === "pairing" || item.kind === "admission") ||
      held ||
      admitting !== null
    ) {
      return;
    }
    admitting = approve;
    refusal = null;
    try {
      await (item.kind === "pairing"
        ? answerPairing(item.request.userCode, approve)
        : answerMachine(item.machine.machineId, approve));
    } catch (error) {
      refusal = failureWords(error);
    } finally {
      admitting = null;
    }
  }
  /**
   * The row stands but cannot be answered yet: the hub is not live. It
   * keeps its place, dimmed, and its answer waits; nothing is sent until it
   * can land.
   */
  const held = $derived(stale);

  /** The row was chosen: it opens, and the panel closes. */
  const chosen = (): void => onchoose();

  /** A press on a notice about a workspace whose session is deleted: a new session, asked in the notice's words to take it on. */
  const takenOn = $derived.by(() => {
    if (item.kind !== "watch" || item.href !== undefined) {
      return;
    }
    const { body, cause, machineId, projectId, title } = item.notice;
    return isAboutWorkspace(cause)
      ? (): void => {
          onchoose();
          askNewSession(
            workWords.takeOn(title, body),
            null,
            projectId ? { projectId } : { machineId }
          );
        }
      : undefined;
  });

  /**
   * One step on the path to HTTPS, laid out: what to do, where or why, and
   * its control, a page to open or its command to copy.
   */
  function tailnetTodo(
    tailnet: TailnetHttps,
    todo: TailnetHttpsTodo
  ): {
    label: string;
    note: string;
    href?: string;
    link?: string;
    command?: string;
  } {
    switch (todo.step) {
      case "enable-magicdns":
      case "enable-https":
        return {
          label:
            todo.step === "enable-magicdns"
              ? tailnetWords.stepMagicDns
              : tailnetWords.stepHttps,
          note: tailnetWords.adminNote,
          href: tailnetWords.dnsPage,
          link: tailnetWords.openDnsPage,
        };
      case "operator":
        return {
          label: tailnetWords.stepOperator,
          note: tailnetWords.runOnce(tailnet.host),
          command: todo.command,
        };
      case "userspace":
        return {
          label: tailnetWords.stepUserspace,
          note: tailnetWords.userspaceNote(tailnet.host),
          href: tailnetWords.userspacePage,
          link: tailnetWords.openDocs,
        };
      case "port":
        break;
    }
    return {
      label: tailnetWords.stepPort(tailnet.port ?? 0),
      note: tailnetWords.portNote(tailnet.host),
      command: todo.command,
    };
  }

  /** Every step on the tailnet's path, while one stands; none once HTTPS is on. */
  const todos = $derived.by(() => {
    if (item.kind !== "tailnet" || item.done) {
      return [];
    }
    const { tailnet } = item;
    return (tailnet.steps ?? []).map((todo) => ({
      step: todo.step,
      done: todo.done,
      ...tailnetTodo(tailnet, todo),
    }));
  });
  /** An approved action waiting for your approval: Deny and Approve stand. */
  const approvable = $derived(
    item.kind === "action" && item.action.state === "proposed"
  );

  /** The permission's own keys (`y`/`a` approve, `n`/`d` deny) while a control here has focus. */
  function onkeydown(event: KeyboardEvent): void {
    if (
      !approvable ||
      isTyping() ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "y" || key === "a") {
      event.preventDefault();
      decide("approve");
    } else if (key === "n" || key === "d") {
      event.preventDefault();
      decide("deny");
    }
  }
</script>

<!-- A meta line's project: its folder in the project's hue, its name a
     name (label role, strong ink). -->
{#snippet projectMark(project: ProjectMarking)}
  <span
    data-slot="project"
    class="mark-line inline-flex min-w-0 flex-none items-center mark-inside"
    data-box
  >
    <IconFolder
      data-needs-card-mark
      aria-hidden="true"
      class="size-icon-16 flex-none"
      style="color: {markColour(project.hue)}"
    />
    <span data-slot="project-name" class="type-label text-tx"
      >{project.name}</span
    >
  </span>
{/snippet}

{#if item.kind === "tool"}
  <ToolNeedsRow {item} {onchoose} />
{:else if item.kind === "relay"}
  <!-- The stream relay's journey: its own card, drawn as Needs you's row
       (its title, the steps, the onboarding meta line), the same card
       Settings › Browsers draws from the same journey. It stands in the
       row's box: its padding and corner, so its title's mark stands in the
       panel's one leading column. -->
  <div
    data-slot="row"
    class="row-inset rounded-sm py-items data-stale:opacity-55"
    data-kind="relay"
    data-share="pane:{item.key}"
    data-stale={stale || undefined}
  >
    <RelayJourney
      candidates={item.journey.candidates}
      domain={relayStore.relayDomain}
      machine={item.journey.machine}
      onact={actOnRelayCard}
      row
      steps={stepsHere(item.journey.steps)}
      summary={item.journey.summary}
      view={item.done ? "done" : "journey"}
    />
  </div>
{:else}
  <!-- lead, end and below are this card's; the row's box, cover, title, wait and want are NeedsRow's. -->
  <NeedsRow
    {held}
    {href}
    kind={item.kind}
    onchoose={chosen}
    onpress={takenOn}
    pressLabel={takenOn && workWords.takeOnLabel(item.title)}
    {onkeydown}
    peek={dismissable !== null}
    share="pane:{item.key}"
    title={item.title}
    titleWraps={item.kind === "offer" && item.offer.kind === "place"}
    want={leanWant}
    wait={item.raisedAt === undefined ? null : dueText(item.raisedAt, waitSpan)}
  >
    {#snippet lead()}
      {#if item.kind === "watch" && item.notice.origin}
        <IconServer aria-hidden="true" class="size-icon-16" />
      {:else if item.kind === "watch"}
        <SessionMark {...sessionMarkOf(item.instanceId)} />
      {:else if item.kind === "tailnet"}
        {#if item.done}
          <LiveDot size="md" status="done" />
        {:else}
          <IconTailnetHttps aria-hidden="true" class="size-icon-16" />
        {/if}
      {:else if item.kind === "pairing"}
        <IconLock aria-hidden="true" class="size-icon-16" />
      {:else if item.kind === "admission"}
        <IconServer aria-hidden="true" class="size-icon-16" />
      {:else if item.kind === "install"}
        <LiveDot size="md" status="failed" />
      {:else if item.kind === "mcp"}
        <IconKey aria-hidden="true" class="size-icon-16" />
      {:else if item.kind === "machine"}
        <IconServer aria-hidden="true" class="size-icon-16" />
      {:else if item.kind === "task"}
        {#if item.reason === "failed"}
          <LiveDot size="md" status="failed" />
        {:else}
          <LiveDot size="md" status="needs" />
        {/if}
      {:else if item.kind === "offer"}
        {#if item.offer.kind === "lfs-refused"}
          <LiveDot size="md" status="needs" tone="caution" />
        {:else}
          <LiveDot size="md" status="needs" />
        {/if}
      {:else if item.kind === "action"}
        {#if item.action.state === "unknown"}
          <LiveDot size="md" status="needs" tone="caution" />
        {:else if item.action.state === "failed"}
          <LiveDot size="md" status="failed" />
        {:else}
          <IconSend aria-hidden="true" class="size-icon-16" />
        {/if}
      {:else}
        <IconDollar aria-hidden="true" class="size-icon-16" />
      {/if}
    {/snippet}
    {#snippet end()}
      {#if dismissable}
        <DismissX
          label={watchWords.dismissNotice(item.title)}
          ondismiss={() =>
            detach(dismissWatchNotice(dismissable.id), "dismissWatchNotice")}
        />
      {/if}
    {/snippet}
    {#snippet below()}
      {#if item.kind === "task"}
        {#if leanPlace}
          <span
            data-slot="meta"
            class="pointer-events-none relative col-start-2 col-end-4 row-3 min-w-0 overflow-hidden type-meta text-ellipsis whitespace-nowrap text-tx-2"
            >{leanPlace}</span
          >
        {/if}
      {:else if item.kind === "action" && call}
        <!-- The exact call: when, through which account, the tool, the arguments. -->
        <!-- An approved action: its reason, then the call (when, through, tool)
           as label and value pairs on the meta type, then the arguments in a
           content well that scrolls, then where it is from, then the answers.
           Everything the call says is read before the choice is made, in the
           order it is made: when, as whom, what, with what. -->
        <dl
          data-slot="call"
          class="pointer-events-none relative col-start-2 col-end-4 row-3 mx-0 mt-items mb-0 grid grid-cols-(--call-cols) gap-x-items type-meta"
          style:--call-cols="auto minmax(0, 1fr)"
        >
          <dt class="text-tx-2">Runs</dt>
          <dd class="m-0 wrap-anywhere text-tx">{call.when}</dd>
          <dt class="text-tx-2">Through</dt>
          <dd class="m-0 wrap-anywhere text-tx">{call.through}</dd>
          <dt class="text-tx-2">Tool</dt>
          <dd data-slot="tool" class="m-0 type-code wrap-anywhere text-tx">
            {call.tool}
          </dd>
        </dl>
        <!-- A scroller with no focusable child is itself in the tab order
           (keyboard-focusable scrollers), so a keyboard scrolls it too. The
           arguments as the hub will send them, pretty-printed: a well the
           pointer and the keyboard can scroll, over the row's cover. -->
        <pre
          class={wellVariants({
            look: "code",
            class:
              "focus-inset relative col-start-2 col-end-4 row-4 my-items max-h-48 overflow-auto whitespace-pre",
          })}
          data-slot="args">{call.args}</pre>
        <span
          data-where
          data-slot="meta"
          class="mark-line pointer-events-none relative col-start-2 col-end-4 row-5 flex min-w-0 items-center gap-items overflow-hidden type-meta text-ellipsis whitespace-nowrap text-tx-2"
        >
          {#if item.project}
            {@render projectMark(item.project)}
          {/if}
          <span class="flex-none">Approved action</span>
          {#if item.action.taskId}
            <span class="flex-none num">{item.action.taskId}</span>
          {/if}
        </span>
      {:else if item.kind === "tailnet"}
        <!-- Where it comes from, under what it wants, as every row's meta
           stands; its steps follow. -->
        <NeedsMeta facts={meta} />
        {#if todos.length > 0}
          <!-- Every step on the path, in order: a step that stands says what to
             do, where or why, and its control; a step taken is its tick and
             its label. -->
          <!-- biome-ignore-start lint/a11y/noRedundantRoles : WebKit drops a list's semantics once its markers are styled away (VoiceOver reads no list); these steps are still a numbered list. -->
          <ol
            data-slot="steps"
            class="relative col-start-2 col-end-4 row-4 mx-0 my-items grid list-none gap-items p-0"
            role="list"
          >
            <!-- biome-ignore-end lint/a11y/noRedundantRoles: the list above -->
            {#each todos as one, index (one.step)}
              <StepRow
                done={one.done}
                doneWord={tailnetWords.stepDone}
                label={one.label}
                n={index + 1}
                step={one.step}
              >
                {#if !one.done}
                  <span
                    data-slot="step-note"
                    class="col-start-2 min-w-0 type-meta wrap-anywhere text-tx-2"
                    >{one.note}</span
                  >
                  {#if one.command}
                    <div
                      data-slot="step-command"
                      class="col-start-2 mt-inside flex min-w-0 [&>*]:min-w-0 [&>*]:flex-auto"
                      data-box
                    >
                      <CopyBox
                        label={tailnetWords.command}
                        text={one.command}
                        wrap
                      />
                    </div>
                  {:else if one.href}
                    <div
                      data-slot="step-link"
                      class="col-start-2 mt-inside flex min-w-0 [&>*]:min-w-0 [&>*]:flex-initial"
                      data-box
                    >
                      <Button
                        href={one.href}
                        icon={IconExternal}
                        label={one.link}
                        rel="noopener"
                        size="sm"
                        target="_blank"
                        variant="neutral"
                      />
                    </div>
                  {/if}
                {/if}
              </StepRow>
            {/each}
          </ol>
        {/if}
      {:else if !(item.kind === "offer" && item.offer.kind === "place")}
        <!-- A place question's title names its project already. -->
        <NeedsMeta facts={meta} />
      {/if}
      {#if item.kind === "tailnet" && item.done}
        <!-- Ticked: the https dashboard to open. -->
        <div
          data-slot="answers"
          class="relative col-start-2 col-end-4 row-5 mt-items flex flex-wrap justify-end gap-items"
        >
          <Button
            href={item.tailnet.dashboard}
            icon={IconExternal}
            label={tailnetWords.openDashboard}
            rel="noopener"
            size="sm"
            target="_blank"
            variant="neutral"
          />
        </div>
      {:else if noticeAnswer}
        <div
          data-slot="answers"
          class="relative col-start-2 col-end-4 row-4 mt-items flex flex-wrap justify-end gap-items"
        >
          {#if refusal}
            <ErrorText message={refusal} title="The hub refused that answer" />
          {/if}
          <Button
            aria-label={noticeAnswer.aria}
            disabled={held}
            label={noticeAnswer.label}
            onclick={() => answerNotice(noticeAnswer.send)}
            pending={answering}
            pendingLabel={noticeAnswer.pending}
            size="sm"
            variant="neutral"
          />
        </div>
      {:else if item.kind === "pairing" || item.kind === "admission"}
        {const who = $derived(
          item.kind === "pairing"
            ? `${item.title}, code ${item.request.userCode}`
            : item.title
        )}
        <div
          data-slot="answers"
          class="relative col-start-2 col-end-4 row-4 mt-items flex flex-wrap justify-end gap-items"
        >
          {#if refusal}
            <ErrorText message={refusal} title="The hub refused that answer" />
          {/if}
          <ActRow
            likely={{
              "aria-label": `${
                item.kind === "pairing" ? "Approve" : "Admit"
              } ${who}`,
              "data-approve": true,
              disabled: held || admitting === false,
              icon: IconTick,
              label: item.kind === "pairing" ? "Approve" : "Admit",
              onclick: () => admitOrDeny(true),
              pending: admitting === true,
              pendingLabel:
                item.kind === "pairing" ? "Approving…" : "Admitting…",
            }}
            other={{
              "aria-label": `Deny ${who}`,
              "data-deny": true,
              disabled: held || admitting === true,
              icon: IconClose,
              label: "Deny",
              onclick: () => admitOrDeny(false),
              pending: admitting === false,
              pendingLabel: "Denying…",
            }}
          />
        </div>
      {:else if item.kind === "action"}
        <div
          data-slot="answers"
          class="relative col-start-2 col-end-4 row-6 mt-items flex flex-wrap justify-end gap-items"
        >
          {#if refusal}
            <ErrorText
              message={refusal}
              title="The hub refused that decision"
            />
          {/if}
          {#if approvable}
            <ActRow
              likely={{
                "aria-label": `Approve ${item.action.tool} on ${item.action.connection}`,
                "data-approve": true,
                disabled: held || deciding,
                icon: IconTick,
                label: APPROVE,
                onclick: () => decide("approve"),
                onkeydown,
              }}
              other={{
                "aria-label": `Deny ${item.action.tool} on ${item.action.connection}`,
                "data-deny": true,
                disabled: held || deciding,
                icon: IconClose,
                label: DENY,
                onclick: () => decide("deny"),
                onkeydown,
              }}
              tone={item.action.destructive ? "plain" : "prominent"}
            />
          {:else}
            <Button
              aria-label="Remove {item.action.tool} on {item.action
                .connection} from Needs you"
              disabled={held || deciding}
              onclick={() => decide("checked")}
              size="sm"
              variant="neutral"
            >
              <IconCheck />
              <span>{REMOVE}</span>
            </Button>
          {/if}
        </div>
      {:else if item.kind === "offer" && item.offer.kind === "place"}
        <PlaceNeeds {held} offer={item.offer} />
      {:else if item.kind === "offer"}
        {const offer = $derived(item.offer)}
        <div
          data-slot="answers"
          class="relative col-start-2 col-end-4 row-4 mt-items flex flex-wrap justify-end gap-items"
        >
          {#if refusal}
            <ErrorText message={refusal} title="The hub refused that answer" />
          {/if}
          {#if offer.kind === "outsider"}
            <ActRow
              likely={{
                disabled: held || offering === "no",
                label: outsiderWords.letThrough,
                onclick: () => answerOffer(true),
                pending: offering === "yes",
                pendingLabel: outsiderWords.lettingThrough,
              }}
              other={{
                disabled: held || offering === "yes",
                label: outsiderWords.drop,
                onclick: () => answerOffer(false),
                pending: offering === "no",
                pendingLabel: outsiderWords.dropping,
              }}
            />
          {:else if offer.kind === "lfs-refused"}
            <Button
              disabled={held}
              label={lfsWords.dismiss}
              onclick={() => answerOffer(false)}
              pending={offering === "no"}
              pendingLabel={lfsWords.dismissing}
              size="sm"
              variant="neutral"
            />
          {:else}
            <ActRow
              likely={{
                disabled: held || offering === "no",
                label: offerWords.build,
                onclick: () => answerOffer(true),
                pending: offering === "yes",
                pendingLabel: offerWords.filing,
              }}
              other={{
                disabled: held || offering === "yes",
                label: offerWords.notNow,
                onclick: () => answerOffer(false),
                pending: offering === "no",
                pendingLabel: offerWords.notNowPending,
              }}
            />
          {/if}
        </div>
      {:else if item.kind === "mcp" && item.why}
        <!-- Why the sign-in ended, the provider's own words under Show
           details, over the row's cover: its press still opens Configure. -->
        <RowFault
          class="relative col-start-2 col-end-4 row-4 mt-inside"
          data-needs-card-mcp-why
          details={item.why}
          reason={mcpWords.signInEndedWhy}
        />
      {/if}
    {/snippet}
  </NeedsRow>
{/if}
