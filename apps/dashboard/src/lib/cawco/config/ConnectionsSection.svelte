<script lang="ts" module>
  import type { GhSignIn } from "@cawco/core/connections";
  import { CONNECTION_SERVICES } from "@cawco/core/words/connections";
  import { projectsStore } from "#lib/cawco/stores/projects.svelte.js";
  import { hub } from "#lib/platform/hub.js";
  import {
    hubData,
    hubDone,
    refusedOrUnreached,
  } from "#lib/platform/hub-read.js";
  import {
    type AppDraft,
    emptyApp,
    nameFor,
    type Service,
    serverUrl,
    type Way,
  } from "./connection-form";

  export const SERVICES: readonly Service[] = CONNECTION_SERVICES;

  /**
   * Whether a way signs in through a page in a tab: an OAuth sign-in, a
   * Linear app's, or a GitHub App's registration. A code sign-in shows its
   * code on the row first, so its page opens from there.
   */
  export const signsInByPage = (way: Way): boolean =>
    way.auth === "oauth" || way.auth === "app";

  /** Whether a way's row exists before anything else is asked of the person: its sign-in starts at once. */
  export const startsSignIn = (service: string, way: Way): boolean =>
    way.auth === "oauth" ||
    way.auth === "device" ||
    (way.auth === "app" && service === "github");

  /** A machine's gh account as Sign in to GitHub lists it, with the connection already made from it. */
  export type GhRow = GhSignIn & { connection?: string };

  /** A gh account's key in the list: its machine, host and login. */
  export const ghKey = (one: GhSignIn) =>
    `${one.machineId}/${one.host}/${one.login}`;

  /** Services ProviderLogo draws a mark for. */
  const MARKED = new Set(["github", "linear", "slack", "gmail"]);
</script>

<script lang="ts">
  import type { ConnectionView } from "@cawco/core/connections";
  import { detach } from "@cawco/core/detach";
  import { configureWords } from "@cawco/core/words/configure";
  import { connectionsWords as words } from "@cawco/core/words/connections";
  import { onMount } from "svelte";
  import { z } from "zod";
  import RowList from "#lib/cawco/config/RowList.svelte";
  import SectionFrame from "#lib/cawco/config/SectionFrame.svelte";
  import SectionRow, {
    type RowNote,
  } from "#lib/cawco/config/SectionRow.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import { offerUndo } from "#lib/cawco/config/undo.js";
  import { TabDraft } from "#lib/cawco/tab-draft.svelte.js";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import {
    Button,
    claimPrimary,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  /**
   * Connections (a signed-in outside service whose key the hub
   * holds; connections.ts on the hub): one row each, led by the service's
   * mark, with the account it signs in as and its state, both the hub's
   * word, and which projects may use it. A row that is not signed in carries
   * its way in: Sign in (OAuth, a Linear app, or a GitHub App's registration,
   * in a tab of its own, the row turning signed in when the hub says so; a
   * code sign-in shows its code on the row), Set key (a field under the row,
   * emptied the moment the hub has the key) or Set app (a Linear app's
   * client, under the row). Signing in to a service that has more than one
   * way asks which first; GitHub's first is the gh a fleet machine is signed
   * in with, one press per account, and where no machine has one, a code.
   * ⋯ holds Projects… (a checklist) and Remove, which goes through at once
   * with Undo in its toast (JOURNEY.md Flow 5).
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { UseClipboard } from "#lib/hooks/use-clipboard.svelte.js";
  import {
    IconConnection,
    IconPlus,
    IconToolTodo,
    IconTrash,
  } from "#lib/icons.js";
  import { failureClause, failureWords } from "#lib/platform/hub-read.js";
  import AddConnectionForm from "./AddConnectionForm.svelte";
  import AppFields from "./AppFields.svelte";

  /** The section's claim on the primary for an open form's Save. */
  const claim = claimPrimary();

  const section = sectionOf("connections");

  /** A field that opens on a press takes the next keystroke. */
  const focusOnOpen = (node: HTMLElement) => {
    node.focus({ preventScroll: true });
  };

  let rows = $state<ConnectionView[]>([]);
  let loaded = $state(false);
  let readError = $state<string | null>(null);
  /**
   * What a row's last action came to, when it failed: by connection name.
   * Kept in this tab through a reload, until the row's next action
   * (DESIGN.md, The Work Outlives Its Surface Rule: a failure stands until
   * the reader acts on it).
   */
  const kept = new TabDraft(
    "cawco:connection-problems",
    z.object({ byName: z.record(z.string(), z.string()) }),
    () => ({ byName: {} })
  );
  onMount(() => kept.keep());
  const problems = kept.value.byName;

  async function read() {
    try {
      const answer = await hubData(
        hub.api.connections.get(),
        refusedOrUnreached
      );
      ({ connections: rows } = answer);
      loaded = true;
      readError = null;
    } catch (error) {
      readError = words.unread(failureClause(error));
    }
  }

  /** Where a Linear app's sign-in comes back: the URL its settings must list. */
  let callbackUrl = $state("");

  onMount(() => {
    callbackUrl = `${window.location.origin}${hub.api.connections.oauth.callback["~path"]}`;
    detach(read(), "read");
    // A GitHub sign-in kept through a reload asks the machines again.
    if (typed.service === "github") {
      detach(readGh(), "readGh");
    }
    // A refused Undo tried again after a reload (SectionFrame) put one back.
    const reread = () => {
      detach(read(), "read");
    };
    window.addEventListener("cawco:config-restored", reread);
    return () => window.removeEventListener("cawco:config-restored", reread);
  });

  const serviceOf = (row: ConnectionView) =>
    SERVICES.find((each) => each.service === row.service.toLowerCase());
  const labelOf = (row: ConnectionView) => serviceOf(row)?.label ?? row.service;
  const takesKey = (row: ConnectionView) =>
    row.auth === "bearer" || row.auth === "header";
  const isGithub = (row: ConnectionView) =>
    row.service.toLowerCase() === "github";
  /** A Linear app whose client is owed. */
  const needsApp = (row: ConnectionView) =>
    row.auth === "app" && !isGithub(row) && !row.app;
  /**
   * A row that signs in through a page: OAuth, a code sign-in, a Linear app
   * once set, or a GitHub App, whose sign-in registers and installs it.
   */
  const signsIn = (row: ConnectionView) =>
    row.auth === "oauth" ||
    row.auth === "device" ||
    (row.auth === "app" && (isGithub(row) || row.app?.service === "linear"));

  /** The hub's state, as the row's word. */
  const STATE = {
    "signed-in": {
      label: words.stateSignedIn,
      status: "done",
      variant: "done",
    },
    "needs-sign-in": {
      label: words.stateNeedsSignIn,
      status: "idle",
      variant: "secondary",
    },
    error: { label: words.stateError, status: "failed", variant: "fail" },
  } as const;

  /** The hub's reasons the row's own button already says. */
  const SAID_BY_BUTTON = new Set([
    words.saidSignIn,
    words.saidSetKey,
    words.saidSetApp,
    words.saidUnderWay,
  ]);

  /**
   * The line under a row: its last failure, its sign-in under way (the
   * hub's, so a reload still says it), or the hub's reason.
   */
  function noteOf(row: ConnectionView): RowNote | undefined {
    const problem = problems[row.name];
    if (problem) {
      return { tone: "fail", text: problem };
    }
    // A code sign-in's code stands under the row (`below`).
    if (row.device) {
      return undefined;
    }
    if (
      (signing[row.name] || row.signIn) &&
      row.auth === "app" &&
      isGithub(row)
    ) {
      return { tone: "busy", text: words.appInstall(labelOf(row)) };
    }
    if (signing[row.name] || row.signIn) {
      return {
        tone: "busy",
        text: words.signingInTab(labelOf(row)),
      };
    }
    if (row.state !== "signed-in" && row.reason === words.saidUnderWay) {
      return { tone: "fail", text: words.signInLapsed };
    }
    if (
      row.state !== "signed-in" &&
      row.reason &&
      !SAID_BY_BUTTON.has(row.reason)
    ) {
      return { tone: "fail", text: row.reason };
    }
    return actsAs(row);
  }

  /** Whom a signed-in GitHub connection acts as, in its row's line. */
  function actsAs(row: ConnectionView): RowNote | undefined {
    if (row.state !== "signed-in") {
      return undefined;
    }
    if (row.gh) {
      return {
        tone: "done",
        text: words.ghActsAs(row.gh.login, row.gh.machine),
      };
    }
    if (row.auth === "device") {
      return { tone: "done", text: words.deviceActsAs(row.account) };
    }
    if (row.app?.service === "github" && row.app.slug) {
      return { tone: "done", text: words.appActsAsItself(row.app.slug) };
    }
    return undefined;
  }

  /** The projects that may use it as its row's one line holds them, two, then "+N"; its editor lists every one. */
  const shownOf = (row: ConnectionView) => {
    const names = row.projects.flatMap((id) => {
      const project = projectsStore.projects.find((each) => each.id === id);
      return project ? [project.name] : [];
    });
    return { chips: names.slice(0, 2), more: names.length - 2 };
  };

  // --- Sign in: a tab of its own; the row says so until the hub's word ---
  //
  // The sign-in under way is the hub's (`signIn` on its row: the page it
  // was sent to, until it lapses), so a reload still shows it, and the
  // row's button starts a fresh one, which replaces it at the hub.

  /** A sign-in asked for and not yet answered by the hub. */
  let signing = $state<Record<string, boolean>>({});
  /** How often a sign-in under way re-reads the hub. Our choice. */
  const WATCH_MS = 2000;

  // While any row's sign-in is under way the hub is read again, until each
  // moves on: signed in, or lapsed past its start's expiry, which the hub
  // says on the row (`signInLapsed`). The tab's handle is never read: a
  // provider's page with Cross-Origin-Opener-Policy cuts it off from this
  // page, which then reads it closed while the sign-in goes on.
  const underWay = $derived(rows.some((row) => row.signIn !== undefined));
  $effect(() => {
    if (!underWay) {
      return;
    }
    const watch = setInterval(() => detach(read(), "read"), WATCH_MS);
    return () => clearInterval(watch);
  });

  /**
   * Starts `name`'s sign-in: in `tab`, opened by the press itself so no
   * pop-up blocker stops it, or with none for a code sign-in, whose code the
   * row then shows. A GitHub App registers under `organization` when named.
   */
  async function startSignIn(
    name: string,
    tab: Window | null,
    organization?: string
  ) {
    signing[name] = true;
    delete problems[name];
    try {
      const { authorizationUrl } = await hubData(
        hub.api.connections({ name })["sign-in"].post({
          origin: window.location.origin,
          ...(organization ? { organization } : {}),
        }),
        refusedOrUnreached
      );
      tab?.location.assign(authorizationUrl);
    } catch (error) {
      tab?.close();
      problems[name] = failureWords(error);
    }
    await read();
    delete signing[name];
  }

  const BLOCKED = words.blocked;

  /**
   * The row's one press: a fresh sign-in, in a new tab, whose start
   * replaces any under way at the hub (connections.ts: each start writes
   * the row's `signInState` anew, so the old one's answer finds nothing).
   * A code sign-in under way is the exception: its code stands on the row,
   * and the press opens the page it is typed into.
   */
  function signIn(row: ConnectionView) {
    if (row.auth === "device") {
      if (row.signIn) {
        if (!window.open(row.signIn.url, "_blank")) {
          problems[row.name] = BLOCKED;
        }
        return;
      }
      // A new code: shown on the row, its page opened from there.
      detach(startSignIn(row.name, null), "startSignIn");
      return;
    }
    const tab = window.open("", "_blank");
    if (!tab) {
      problems[row.name] = BLOCKED;
      return;
    }
    detach(startSignIn(row.name, tab), "startSignIn");
  }

  // --- Set key: a field under the row, emptied once the hub holds it ---

  /** The row whose key is being set, by its id. */
  let keying = $state<string | null>(null);
  let key = $state("");
  let keyPending = $state(false);

  async function saveKey(row: ConnectionView) {
    keyPending = true;
    delete problems[row.name];
    try {
      await hubDone(
        hub.api.connections({ name: row.name }).key.put({ key }),
        refusedOrUnreached
      );
      key = "";
      keying = null;
    } catch (error) {
      problems[row.name] = failureWords(error);
    } finally {
      keyPending = false;
    }
    await read();
  }

  // --- A code sign-in's code: copied from the row ---------------------------

  /** The copy of a code, and the row it was copied from. */
  const clipboard = new UseClipboard();
  let copiedFrom = $state<string | null>(null);
  function copyCode(row: ConnectionView) {
    if (!row.device) {
      return;
    }
    copiedFrom = row.name;
    detach(clipboard.copy(row.device.userCode), "copy");
  }

  // --- Set app: a Linear app's client, under the row -----------------------

  /** The row whose app is being set, by its id. */
  let appFor = $state<string | null>(null);
  let rowApp = $state<AppDraft>(emptyApp());
  let appPending = $state(false);
  /** Each secret field shown in the clear, by its id. */

  async function saveApp(row: ConnectionView) {
    // A Linear app signs in once it is set: its tab opens on the press.
    const tab = openTab(row.name);
    if (!tab) {
      return;
    }
    appPending = true;
    delete problems[row.name];
    try {
      await hubDone(
        hub.api.connections({ name: row.name }).app.put(rowApp),
        refusedOrUnreached
      );
      rowApp = emptyApp();
      appFor = null;
    } catch (error) {
      tab?.close();
      problems[row.name] = failureWords(error);
      appPending = false;
      return;
    }
    appPending = false;
    await read();
    await startSignIn(row.name, tab);
  }

  /** A tab for a sign-in, opened by the press itself; a blocked one is said on its row. */
  function openTab(name: string): Window | null {
    const tab = window.open("", "_blank");
    if (!tab) {
      problems[name] = BLOCKED;
    }
    return tab;
  }

  // --- Sign in to a service: the way, the account's words, then its way in ---

  /**
   * The form as typed, kept in this tab so a reload or a trip to another
   * page opens it again as it was (The Work Outlives Its Surface Rule): the
   * service, its way, the account's words, the address, an app's ids, and
   * the refusal it last showed. Never a key or a secret: the form asks for
   * those again and says why (`secretTyped`).
   */
  const addDraft = new TabDraft(
    "cawco:connection-add",
    z.object({
      service: z.string().nullable(),
      way: z.string().nullable(),
      account: z.string(),
      address: z.string(),
      /** A GitHub App's organization, empty for the person's own account. */
      organization: z.string(),
      clientId: z.string(),
      /** A key or secret was typed before the page went away. */
      secretTyped: z.boolean(),
      problem: z.string().nullable(),
    }),
    () => ({
      service: null,
      way: null,
      account: "",
      address: "",
      organization: "",
      clientId: "",
      secretTyped: false,
      problem: null,
    })
  );
  onMount(() => addDraft.keep());
  const typed = addDraft.value;
  const adding = $derived(
    SERVICES.find((each) => each.service === typed.service) ?? null
  );
  /**
   * The open form whose Save is the section's act: the add form's (which
   * holds its own claim), else a row's Set app, else a row's Set key; none
   * while no form stands open, when the head's Sign in to is the act. Each
   * row carries the same forms, and one form's Save holds the primary.
   */
  const formAct = $derived.by<"add" | "app" | "key" | null>(() => {
    if (adding !== null) {
      return "add";
    }
    if (appFor !== null) {
      return "app";
    }
    return keying === null ? null : "key";
  });
  const addWay = $derived(
    adding?.ways.find((way) => way.label === typed.way) ??
      adding?.ways[0] ??
      null
  );
  let addressProblem = $state<string | null>(null);
  let addKey = $state("");
  let addApp = $state<AppDraft>({ ...emptyApp(), clientId: typed.clientId });
  let addPending = $state(false);
  /** The secrets asked for again after a reload, until one is typed. */
  const secretAskedAgain = $derived(
    typed.secretTyped && addKey === "" && addApp.clientSecret === ""
  );
  $effect(() => {
    typed.clientId = addApp.clientId;
  });

  function startAdding(service: Service) {
    addDraft.clear();
    typed.service = service.service;
    typed.way = service.ways[0]?.label ?? null;
    typed.address = service.url ?? "";
    addressProblem = null;
    addKey = "";
    addApp = emptyApp();
    if (service.service === "github") {
      detach(readGh(), "readGh");
    }
  }

  // --- Sign in to GitHub's first way: a machine's gh, one press an account ---

  /** Each connected machine's gh accounts, as the hub last asked them; null while it asks. */
  let gh = $state<{ signIns: GhRow[]; unread: string[] } | null>(null);
  let ghProblem = $state<string | null>(null);
  /** The account a press is connecting, by {@link ghKey}. */
  let ghPending = $state<string | null>(null);
  const listOf = new Intl.ListFormat(undefined, { type: "conjunction" });

  /**
   * Asks the hub for every machine's gh accounts. Where none is signed in,
   * the form moves on to a code, unless the person picked a way since.
   */
  async function readGh() {
    gh = null;
    ghProblem = null;
    const offered = typed.way;
    try {
      gh = await hubData(
        hub.api["github-sign-in"].gh.get(),
        refusedOrUnreached
      );
    } catch (error) {
      ghProblem = words.ghUnread(failureClause(error));
      gh = { signIns: [], unread: [] };
    }
    const ways = adding?.ways ?? [];
    const ghWay = ways.find((way) => way.auth === "gh");
    const codeWay = ways.find((way) => way.auth === "device");
    if (
      gh.signIns.length === 0 &&
      typed.way === offered &&
      offered === ghWay?.label &&
      codeWay
    ) {
      typed.way = codeWay.label;
    }
  }

  async function connectGh(one: GhRow) {
    ghPending = ghKey(one);
    ghProblem = null;
    try {
      await hubDone(
        hub.api["github-sign-in"].gh.post({
          machineId: one.machineId,
          host: one.host,
          login: one.login,
        }),
        refusedOrUnreached
      );
      stopAdding();
    } catch (error) {
      ghProblem = failureWords(error);
    } finally {
      ghPending = null;
    }
    await read();
  }

  function stopAdding() {
    addDraft.clear();
    addKey = "";
    addApp = emptyApp();
  }

  // What the page holds of a secret is only whether one was typed.
  $effect(() => {
    if (addKey !== "" || addApp.clientSecret !== "") {
      typed.secretTyped = true;
    }
  });

  /** What follows the row's making: its key, or a Linear app's client, said on the row when refused. */
  async function setUp(
    name: string,
    service: string,
    way: Way,
    typedKey: string,
    typedApp: AppDraft
  ) {
    addKey = "";
    addApp = emptyApp();
    if (startsSignIn(service, way)) {
      return true;
    }
    try {
      const connection = hub.api.connections({ name });
      await hubDone(
        way.auth === "app"
          ? connection.app.put(typedApp)
          : connection.key.put({ key: typedKey }),
        refusedOrUnreached
      );
      return true;
    } catch (error) {
      problems[name] = failureWords(error);
      return false;
    }
  }

  async function add(event: SubmitEvent) {
    event.preventDefault();
    const service = adding;
    const way = addWay;
    if (!(service && way)) {
      return;
    }
    const url = service.serverExample ? serverUrl(typed.address) : service.url;
    if (!url) {
      addressProblem = words.serverAddressProblem;
      return;
    }
    // The sign-in tab opens on the press, before anything is awaited.
    const byPage = signsInByPage(way);
    const tab = byPage ? window.open("", "_blank") : null;
    if (byPage && !tab) {
      typed.problem = BLOCKED;
      return;
    }
    const name = nameFor(service.service, typed.account);
    addPending = true;
    typed.problem = null;
    try {
      await hubDone(
        hub.api.connections.post({
          name,
          service: service.service,
          account: typed.account.trim(),
          transport: "http",
          url,
          auth: way.auth,
        }),
        refusedOrUnreached
      );
    } catch (error) {
      tab?.close();
      typed.problem = failureWords(error);
      addPending = false;
      return;
    }
    // The row exists now: what follows is said on it.
    const typedKey = addKey;
    const typedApp = addApp;
    const organization =
      way.auth === "app" ? typed.organization.trim() : undefined;
    addDraft.clear();
    addPending = false;
    await read();
    const ready = await setUp(name, service.service, way, typedKey, typedApp);
    if (ready && (tab || way.auth === "device")) {
      await startSignIn(name, tab, organization);
      return;
    }
    tab?.close();
    await read();
  }

  // --- Remove: at once, with Undo in the toast (config/undo.ts) ---

  /** The connection whose removal the hub is taking. */
  let removing = $state<string | null>(null);
  async function remove(row: ConnectionView) {
    removing = row.name;
    delete problems[row.name];
    try {
      const deleted = await hubData(
        hub.api.connections({ name: row.name }).delete(),
        refusedOrUnreached
      );
      // The hub puts it back whole, key and projects with it; the list is
      // read again, as after every change here.
      offerUndo(
        "connection",
        `deleted:${row.name}`,
        configureWords.removed(labelOf(row)),
        deleted,
        () => read(),
        { section: "/config/connections", name: labelOf(row) },
        () => read()
      );
    } catch (error) {
      problems[row.name] = failureWords(error);
    } finally {
      removing = null;
    }
    await read();
  }

  // --- Projects… -----------------------------------------------------------

  let choosing = $state<ConnectionView | null>(null);
  let chooseAnchor = $state<HTMLElement | null>(null);
  function chooseFor(row: ConnectionView) {
    // Rows are named by their service, which two accounts share: the row
    // is found by its place in the list.
    const at = rows.findIndex((each) => each.name === row.name);
    chooseAnchor =
      document
        .querySelectorAll<HTMLElement>(
          'ul[aria-label="Connections"] > [data-row-name]'
        )
        [at]?.querySelector<HTMLElement>('[data-slot="controls"]') ?? null;
    choosing = row;
  }
  async function toggle(row: ConnectionView, project: string, on: boolean) {
    const projects = on
      ? [...new Set([...row.projects, project])]
      : row.projects.filter((each) => each !== project);
    delete problems[row.name];
    try {
      const next = await hubData(
        hub.api.connections({ name: row.name }).patch({ projects }),
        refusedOrUnreached
      );
      rows = rows.map((each) => (each.name === next.name ? next : each));
      choosing = next;
    } catch (error) {
      problems[row.name] = failureWords(error);
    }
  }
</script>

{#snippet signInMenu(blocked: string | null, head: PrimaryClaim | undefined)}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger disabled={blocked !== null}>
      {#snippet child({ props })}
        <Button
          primary={head}
          {...props}
          icon={IconPlus}
          label={words.signInTo}
          title={blocked ?? undefined}
        />
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end" class="w-auto" min="regular">
      {#each SERVICES as service (service.service)}
        <DropdownMenu.Item onSelect={() => startAdding(service)}>
          <ProviderLogo provider={service.service} />
          <span>{service.label}</span>
        </DropdownMenu.Item>
      {/each}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/snippet}

<!-- Sign in to GitHub's first way: each account a fleet machine's gh is
     signed in to, its scopes, and one press that connects it. -->
{#snippet ghAccounts()}
  <div data-slot="gh" class="flex min-w-0 flex-col gap-items">
    {#if gh === null}
      <p class="type-meta text-tx-2" role="status">{words.ghLooking}</p>
    {:else}
      {#if gh.signIns.length > 0}
        <ul aria-label={words.ghList} class="flex min-w-0 flex-col gap-groups">
          {#each gh.signIns as one (ghKey(one))}
            <li
              data-slot="gh-account"
              aria-label={words.ghAccountOn(one.login, one.machine)}
              class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-items"
            >
              <span class="flex min-w-0 grow basis-0 flex-col gap-inside">
                <span class="type-label wrap-anywhere text-tx">{one.login}</span
                >
                <span class="type-meta wrap-anywhere text-tx-2"
                  >{words.ghWhere(one.machine, one.host)}</span
                >
                <span
                  data-slot="gh-scopes"
                  class="flex min-w-0 flex-wrap items-center gap-inside"
                >
                  <span class="sr-only">{words.ghScopes}</span>
                  {#each one.scopes as scope (scope)}
                    <Badge variant="secondary"><span>{scope}</span></Badge>
                  {:else}
                    <span class="type-meta text-tx-2">{words.ghScopesNone}</span
                    >
                  {/each}
                </span>
              </span>
              {#if one.connection}
                <Badge data-gh-connected status="done" variant="done"
                  ><span>{words.ghConnected}</span></Badge
                >
              {:else}
                <Button
                  aria-label={words.ghConnectOne(one.login, one.machine)}
                  disabled={ghPending !== null && ghPending !== ghKey(one)}
                  label={words.ghConnect}
                  onclick={() => connectGh(one)}
                  pending={ghPending === ghKey(one)}
                  pendingLabel={words.ghConnecting}
                  size="sm"
                />
              {/if}
            </li>
          {/each}
        </ul>
      {:else if !ghProblem}
        <p class="max-w-measure type-meta text-pretty text-tx-2">
          {words.ghNone}
        </p>
      {/if}
      {#if gh.unread.length > 0}
        <p class="max-w-measure type-meta text-pretty text-tx-2">
          {words.ghUnanswered(listOf.format(gh.unread))}
        </p>
      {/if}
      {#if ghProblem}
        <p
          data-slot="gh-problem"
          class="type-meta wrap-anywhere text-danger"
          role="alert"
        >
          {ghProblem}
        </p>
      {/if}
    {/if}
  </div>
{/snippet}

<!-- The sign-in form opens where it was asked for: under the empty
     state's cards, or at the head of the list under its menu. -->
{#snippet addForm(service: Service)}
  <AddConnectionForm
    {callbackUrl}
    gh={ghAccounts}
    oncancel={stopAdding}
    onsubmit={add}
    onway={(label) => {
      typed.way = label;
    }}
    pending={addPending}
    problem={typed.problem}
    {secretAskedAgain}
    {service}
    way={addWay}
    bind:account={
      () => typed.account,
      (next) => {
        typed.account = next;
      }
    }
    bind:address={
      () => typed.address,
      (next) => {
        typed.address = next;
      }
    }
    bind:addressProblem
    bind:app={addApp}
    bind:key={addKey}
    bind:organization={
      () => typed.organization,
      (next) => {
        typed.organization = next;
      }
    }
  />
{/snippet}

<SectionFrame
  actBelow={formAct !== null}
  problem={readError}
  ready={loaded}
  {section}
>
  {#snippet actions(blocked, head)}
    {#if rows.length > 0}
      {@render signInMenu(blocked, head)}
    {/if}
  {/snippet}

  {#if adding && rows.length > 0}
    {@render addForm(adding)}
  {/if}

  {#if rows.length === 0}
    <!-- The Empty Starts Work Rule, its by-hand branch: a sign-in is the
         service asking you, so Caw can't start it. The line says so, and
         each card signs in to one service, its row then saying how it goes. -->
    <div
      data-slot="connections-page-empty"
      class="@container flex flex-col gap-items"
    >
      <p
        data-slot="empty-line"
        class="type-body max-w-measure text-pretty text-tx-2"
      >
        {words.emptyLine}
      </p>
      <!-- The starter cards' recipe (SuggestionCards.svelte): raised, the tile
           shadow, every card one height, one column when narrow. -->
      <ul
        data-slot="cards"
        aria-label={words.servicesLabel}
        class="grid auto-rows-fr grid-cols-1 gap-items @sm:grid-cols-(--cards-cols)"
        style:--cards-cols={"repeat(auto-fill, minmax(min(100%, calc(var(--spacing) * 44)), 1fr))"}
      >
        {#each SERVICES as service (service.service)}
          <li>
            <button
              class={elevatedVariants({
                look: "panel",
                press: true,
                class:
                  "mark-line type-label flex size-full min-h-14 items-center mark-inside text-start text-tx",
              })}
              data-slot="connections-page-card"
              onclick={() => startAdding(service)}
              type="button"
            >
              <ProviderLogo class="flex-none" provider={service.service} />
              <span>{words.signInService(service.label)}</span>
            </button>
          </li>
        {/each}
      </ul>
      {#if adding}
        {@render addForm(adding)}
      {/if}
    </div>
  {:else}
    <RowList label={words.list}>
      {#each rows as row (row.id)}
        {const shown = $derived(shownOf(row))}
        {const marked = $derived(MARKED.has(row.service.toLowerCase()))}
        <SectionRow
          actions={[
            {
              label: words.projects,
              icon: IconToolTodo,
              onselect: () => chooseFor(row),
            },
            ...(row.auth === "app" && !isGithub(row)
              ? [
                  {
                    label: words.setApp,
                    icon: IconConnection,
                    onselect: () => {
                      rowApp = emptyApp();
                      appFor = row.id;
                    },
                  },
                ]
              : []),
            {
              label: words.remove,
              icon: IconTrash,
              destructive: true,
              disabled: removing === row.name,
              onselect: () => remove(row),
            },
          ]}
          meta={row.account}
          name={labelOf(row)}
          note={noteOf(row)}
        >
          {#snippet tile()}
            {#if marked}
              <ProviderLogo provider={row.service.toLowerCase()} />
            {:else}
              <IconConnection />
            {/if}
          {/snippet}
          {#snippet below()}
            {#if row.device && !problems[row.name]}
              <!-- A code sign-in's code: the person enters it on GitHub's
                   page, opened from the row's button. -->
              <p
                data-slot="device-code"
                class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-inside type-meta text-tx-2"
                role="status"
              >
                <span>{words.deviceEnter}</span>
                <code class="type-code text-tx select-all"
                  >{row.device.userCode}</code
                >
                <Button
                  label={copiedFrom === row.name && clipboard.copied
                    ? words.deviceCopied
                    : words.deviceCopy}
                  onclick={() => copyCode(row)}
                  size="xs"
                  variant="ghost"
                />
              </p>
            {/if}
            {#if appFor === row.id}
              <Unfold
                ><form
                  data-slot="row-app"
                  aria-label={words.appOf(labelOf(row))}
                  class="flex min-w-0 max-w-measure flex-col gap-items py-items"
                  onsubmit={(event) => {
                    event.preventDefault();
                    saveApp(row);
                  }}
                >
                  <AppFields
                    at="app-{row.name}"
                    {callbackUrl}
                    bind:draft={rowApp}
                  />
                  <div class="flex justify-end gap-items">
                    <Button
                      disabled={appPending}
                      label={words.cancel}
                      onclick={() => {
                        appFor = null;
                        rowApp = emptyApp();
                      }}
                      size="xs"
                      variant="ghost"
                    />
                    <Button
                      primary={formAct === "app" ? claim : undefined}
                      label={words.saveApp}
                      pending={appPending}
                      pendingLabel={words.saving}
                      size="xs"
                      type="submit"
                    />
                  </div>
                </form></Unfold
              >
            {/if}
            {#if keying === row.id}
              <Unfold
                ><form
                  data-slot="row-ask"
                  aria-label={words.key(labelOf(row))}
                  class="flex min-w-0 flex-wrap items-center gap-x-items gap-y-inside type-meta text-tx"
                  onsubmit={(event) => {
                    event.preventDefault();
                    saveKey(row);
                  }}
                >
                  <Input
                    aria-label={words.rowKey(labelOf(row), row.account)}
                    autocomplete="off"
                    class="max-w-96 grow basis-56"
                    measure="shrink"
                    required
                    type="password"
                    {@attach focusOnOpen}
                    bind:value={key}
                  />
                  <Button
                    primary={formAct === "key" ? claim : undefined}
                    label={words.saveKey}
                    pending={keyPending}
                    pendingLabel={words.saving}
                    size="xs"
                    type="submit"
                  />
                  <Button
                    label={words.cancel}
                    onclick={() => {
                      keying = null;
                      key = "";
                    }}
                    size="xs"
                    variant="ghost"
                  />
                </form></Unfold
              >
            {/if}
          {/snippet}
          {#snippet badge()}
            <Badge
              data-state={row.state}
              status={STATE[row.state].status}
              variant={STATE[row.state].variant}
              ><span>{STATE[row.state].label}</span></Badge
            >
          {/snippet}
          {#snippet trailing()}
            {#if shown.chips.length > 0}
              <span class="inline-flex flex-wrap items-center gap-inside">
                <span class="sr-only">{words.projectsMayUse}</span>
                {#each shown.chips as chip (chip)}
                  <Badge variant="secondary"><span>{chip}</span></Badge>
                {/each}
                {#if shown.more > 0}
                  <Badge variant="ghost"
                    ><span data-slot="num" class="num"
                      >{words.more(shown.more)}</span
                    ></Badge
                  >
                {/if}
              </span>
            {/if}
            {#if row.state !== "signed-in" && needsApp(row) && appFor !== row.id}
              <Button
                label={words.setAppNow}
                onclick={() => {
                  rowApp = emptyApp();
                  appFor = row.id;
                }}
                size="sm"
                variant="neutral"
              />
            {:else if row.state !== "signed-in" && signsIn(row)}
              <!-- While one is under way the press starts a fresh sign-in;
                   a code sign-in's opens the page its code is typed into. -->
              {const again = $derived(
                row.device ? words.deviceOpen : words.signInAgain
              )}
              <Button
                aria-label="{row.signIn ? again : words.signIn} {labelOf(
                  row
                )} {row.account}"
                data-sign-in
                label={row.signIn ? again : words.signIn}
                onclick={() => signIn(row)}
                pending={signing[row.name] ?? false}
                pendingLabel={words.signingIn}
                size="sm"
                variant="neutral"
              />
            {:else if row.state !== "signed-in" && takesKey(row) && keying !== row.id}
              <Button
                label={words.setKey}
                onclick={() => {
                  key = "";
                  keying = row.id;
                }}
                size="sm"
                variant="neutral"
              />
            {/if}
          {/snippet}
        </SectionRow>
      {/each}
    </RowList>
  {/if}
</SectionFrame>

<Popover.Root
  bind:open={
    () => choosing !== null,
    (next) => {
      if (!next) {
        choosing = null;
      }
    }
  }
>
  <Popover.Content
    align="end"
    customAnchor={chooseAnchor}
    gap="none"
    pad="rows"
    width="narrow"
  >
    {#if choosing}
      {const row = $derived(choosing)}
      <p class="type-label px-inset pt-items pb-inside text-tx">
        {words.projectsFor(labelOf(row))}
      </p>
      <ul class="flex flex-col">
        {#each projectsStore.projects as project (project.id)}
          <li>
            <label
              class={menuItemVariants({
                class: "type-label flex items-center gap-items text-tx",
              })}
              data-menu-item
            >
              <Checkbox
                data-box
                bind:checked={
                  () => row.projects.includes(project.id),
                  (on) => toggle(row, project.id, on)
                }
              />
              <span>{project.name}</span>
            </label>
          </li>
        {/each}
      </ul>
    {/if}
  </Popover.Content>
</Popover.Root>
