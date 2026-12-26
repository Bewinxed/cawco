<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import type { InstallSignIn } from "@cawco/core/install";
  /**
   * Reach: the window's details for a machine not yet added, under the two
   * ways in as tabs (Over SSH, By a command), the one the entry point
   * implied chosen as it opens, else Over SSH.
   *
   * Over SSH: where it is (`user@host` or a Host the hub's ssh knows, a port
   * when it isn't 22), how it signs in (the hub's key; a password once,
   * which plants the hub's key and is then forgotten; or a key the person
   * puts there, its line shown to copy), the promise that the person may
   * leave, and what the installer needs. Everything is checked here before
   * anything starts, its words on the line kept under the field, the field
   * shaking once. A second Add machine for a machine mid-install opens that
   * install.
   *
   * By a command, on a hub that answers its own computer alone: the way to
   * open it to the network (OpenNetwork), and once it is open, the rest.
   *
   * By a command: the hub's addresses one per kind with where each works,
   * the one line with its one-time code, what it may ask, what it does on
   * a machine that has CawCo, what the installer needs. Copy command is the
   * start: the install's row arrives in the band and the hub listens.
   *
   * A tab switches in place: the panes cross-fade inside the window's
   * resize, and what was typed in each stays (the draft is the hub's).
   */
  import { commonWords } from "@cawco/core/words/common";
  import { connectWords } from "@cawco/core/words/connect";
  import { listensWords } from "@cawco/core/words/listens";
  import { flushSync } from "svelte";
  import {
    Button,
    buttonVariants,
    claimPrimary,
  } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { UseClipboard } from "#lib/hooks/use-clipboard.svelte.js";
  import { IconChevronDown } from "#lib/icons.js";
  import { crossIn, crossOut } from "#lib/platform/arrives.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { loopInStep } from "#lib/platform/motion/in-step.svelte.js";
  import { departBox } from "#lib/platform/motion/share.svelte.js";
  import { hubAuth } from "../hub-auth.svelte";
  import OpenNetwork from "../OpenNetwork.svelte";
  import Checklist, { departChecks } from "./Checklist.svelte";
  import Choice from "./Choice.svelte";
  import { connect, phone } from "./installs.svelte";
  import MonoWell from "./MonoWell.svelte";
  import PasswordField from "./PasswordField.svelte";
  import { CONNECT_WAYS } from "./ways";

  const primary = claimPrimary();

  const route = $derived(connect.tab);
  const join = $derived(connect.join);
  /** The hub has no SSH key: nothing can sign in by key, nor plant one. */
  const noKey = $derived(connect.known && connect.sshPublicKey === null);

  const SIGN_INS: { value: InstallSignIn; words: string; says?: string }[] = [
    { value: "key", words: "with the hub's key" },
    {
      value: "password",
      words: "with a password, once",
      says: "It plants the hub's key, then the hub forgets it.",
    },
    { value: "by-hand", words: "I'll put the key there myself" },
  ];

  /**
   * The hub's key, by hand: a two-line well on the desk. On a phone one line
   * when it follows the hub's-key variant and two after the password one, so
   * either neighbour stands 36px or more from it (the height ladder).
   */
  let cameFrom = $state<InstallSignIn>("key");
  const keyRows = $derived(phone.current && cameFrom !== "password" ? 1 : 2);
  const keyLines = $derived.by(() => {
    const key = connect.sshPublicKey ?? "";
    if (keyRows === 1) {
      return [key];
    }
    // Two lines: the one line wrapped at its middle, so the whole key shows.
    const half = Math.ceil(key.length / 2);
    return [key.slice(0, half), key.slice(half)];
  });

  /** The port's field stands open: asked for, or holding a port. */
  let portOpen = $state(false);
  let portField = $state<HTMLInputElement | null>(null);

  /** The check's words under the field, empty until there are any. */
  let said = $state("");
  $effect(() => {
    // A password typed again clears the words the last check said of it.
    if (connect.password) {
      said = "";
    }
  });
  let targetField = $state<HTMLInputElement | null>(null);
  let pending = $state(false);
  let refused = $state("");

  function edit(patch: Partial<typeof connect.fields>) {
    said = "";
    refused = "";
    connect.edit(patch);
  }

  /** The field shakes once on a refusal; with less motion it only says why. */
  let shakes = $state(false);

  const PORT = /^\d+$/u;
  const SPACE = /\s/u;
  const SCHEME = /^https?:\/\//u;
  const LINE_BREAK = /[\r\n]/u;
  /** What stops an SSH install before anything starts, in words; empty when nothing does. */
  function check(): string {
    const target = connect.fields.target.trim();
    if (!target) {
      return "Type the machine's address: user@host, or a Host from the hub's ~/.ssh/config.";
    }
    if (SPACE.test(target)) {
      return "An address has no spaces: user@host, or a Host from the hub's ~/.ssh/config.";
    }
    if (target.startsWith("-")) {
      return "An address can't start with a dash.";
    }
    const port = connect.fields.port.trim();
    if (
      port &&
      !(PORT.test(port) && Number(port) >= 1 && Number(port) <= 65_535)
    ) {
      return "The port is a whole number from 1 to 65535.";
    }
    if (connect.fields.signIn === "password") {
      if (!connect.password) {
        return "Type the machine's password for its one sign-in.";
      }
      if (LINE_BREAK.test(connect.password)) {
        return "That password has a line break, which SSH can't be handed.";
      }
    }
    return "";
  }

  async function addOverSsh() {
    said = check();
    if (said) {
      shakes = true;
      return;
    }
    const target = connect.fields.target.trim();
    const port = connect.fields.port.trim()
      ? Number(connect.fields.port)
      : null;
    // A machine mid-install: its window, at Running.
    const running = connect.runningFor(target, port);
    if (running) {
      connect.openInstall(running.id, connect.anchor);
      return;
    }
    pending = true;
    departChecks();
    if (targetField) {
      departBox("connect-title", targetField, false);
    }
    try {
      await connect.start({
        route: "ssh",
        target,
        ...(port === null ? {} : { port }),
        signIn: connect.fields.signIn,
        ...(connect.fields.signIn === "password"
          ? { password: connect.password }
          : {}),
      });
    } catch (error) {
      refused = error instanceof Error ? error.message : String(error);
      shakes = true;
    } finally {
      pending = false;
    }
  }

  // ---- By a command ------------------------------------------------------

  /** The four kinds of address, each with where it works; the hub's first of each. */
  const KINDS = [
    {
      kind: "tailscale",
      name: "Tailscale",
      where: "anywhere on the tailnet",
      missing: ["No Tailscale address", "Tailscale isn't on the hub's machine"],
      match: (label: string) => label === "Tailscale",
    },
    {
      kind: "tailscale-dns",
      name: "Tailscale name",
      where: "anywhere on the tailnet",
      missing: ["No Tailscale name", "MagicDNS is off on the tailnet"],
      match: (label: string) => label === "Tailscale DNS",
    },
    {
      kind: "lan",
      name: "This network only",
      where: "not for a Mac",
      missing: ["No network address", "the hub's machine has none"],
      match: (label: string) =>
        !["Tailscale", "Tailscale DNS", connectWords.onThisNetwork].includes(
          label
        ),
    },
    {
      kind: "local",
      name: "This network or ZeroTier",
      where: "not for a Mac",
      missing: ["No .local name", "it is off on the hub"],
      match: (label: string) => label === connectWords.onThisNetwork,
    },
  ] as const;

  const addresses = $derived(
    KINDS.map((kind) => ({
      ...kind,
      address:
        join?.addresses.find((one) => kind.match(one.label))?.url ?? null,
    }))
  );

  /** The address chosen: the draft's, else the first the hub has. */
  const address = $derived(
    connect.fields.address &&
      addresses.some((one) => one.address === connect.fields.address)
      ? connect.fields.address
      : (addresses.find((one) => one.address)?.address ?? null)
  );
  const code = $derived(connect.hubDraft?.code ?? null);
  const line = $derived(
    address && code ? `curl -fsSL ${address}/install.sh?code=${code} | sh` : ""
  );

  const clipboard = new UseClipboard();
  /** "Copied · Listening for it…" while the copy settles, before Running. */
  let copied = $state(false);
  async function copyCommand() {
    if (!(address && line)) {
      return;
    }
    pending = true;
    refused = "";
    try {
      await clipboard.copy(line);
      copied = true;
      departChecks();
      await connect.start(
        { route: "command", address },
        dur("--duration-loop")
      );
    } catch (error) {
      copied = false;
      refused = error instanceof Error ? error.message : String(error);
    } finally {
      pending = false;
    }
  }

  /** Where the read of the hub's addresses stands: under way, refused, read with none to give, or read. */
  const reads = $derived.by((): "failed" | "none" | "reading" | "some" => {
    if (connect.joinFailed) {
      return "failed";
    }
    if (!join) {
      return "reading";
    }
    return address ? "some" : "none";
  });

  /** The command box's words while there is no command, by why. */
  const NO_LINE = {
    failed: connectWords.noCommandYet,
    none: connectWords.noCommandNoAddress,
    reading: connectWords.readingAddresses,
    some: connectWords.gettingCommand,
  } as const;

  /**
   * The window read the hub's key and addresses as it opened. While the tab
   * in front waits on what the hub lacks (its key; an address, or a read
   * that failed), that is asked again now and then: Reach changes on its own
   * once the hub has it.
   */
  const waitsOn = $derived.by((): "addresses" | "key" | null => {
    if (route === "ssh") {
      return noKey ? "key" : null;
    }
    return reads === "failed" || reads === "none" ? "addresses" : null;
  });
  $effect(() => {
    if (!waitsOn) {
      return;
    }
    const read = () =>
      waitsOn === "key" ? connect.load() : connect.loadJoin();
    const again = setInterval(() => detach(read(), "read again"), 3000);
    return () => clearInterval(again);
  });
  let rereading = $state(false);
  async function readAgain() {
    rereading = true;
    try {
      await connect.loadJoin();
    } finally {
      rereading = false;
    }
  }

  /** Why Copy command can't start yet, in words beside it; empty when it can. */
  const copyWaits = $derived.by(() => {
    if (copied || line) {
      return "";
    }
    if (reads === "none") {
      return connectWords.waitsForAnAddress;
    }
    return reads === "some"
      ? "Waits for the hub's line"
      : connectWords.waitsForAddresses;
  });

  const user = $derived(
    connect.fields.target.includes("@")
      ? connect.fields.target.slice(0, connect.fields.target.indexOf("@"))
      : "its login user"
  );

  /**
   * The step's acts, held at the foot of what scrolls: over a phone's
   * keyboard the step is taller than the room left, and its button stays in
   * sight. The row stands on the body's own foot padding, and what runs on
   * under it fades out over the step's gap above it. The body brings a field
   * into view clear of it (`data-sticky-foot`, Dialog.Content).
   */
  const ACTS =
    "sticky -bottom-inset z-1 -mb-inset flex items-center justify-end gap-items ground-here pb-inset before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-items before:bg-linear-to-b/srgb before:from-ground-clear before:to-ground-here";
</script>

<div class="flex flex-col gap-items">
  <!-- The two ways in, the house's tab switch; each tab's details stay as
       typed while the other shows (the hub's draft). -->
  <Tabs
    onValueChange={(next) => {
      said = "";
      refused = "";
      const way = CONNECT_WAYS.find((one) => one.route === next);
      if (way) {
        connect.chooseTab(way.route);
      }
    }}
    value={route}
    values={CONNECT_WAYS.map((way) => way.route)}
  >
    <TabsList aria-label="How to add it">
      {#each CONNECT_WAYS as way (way.route)}
        <TabItem
          aria-controls="connect-tab-panel"
          icon={way.icon}
          id={`connect-tab-${way.route}`}
          label={way.name}
          value={way.route}
        />
      {/each}
    </TabsList>
  </Tabs>

  <div class="grid">
    {#key route}
      <div
        id="connect-tab-panel"
        role="tabpanel"
        aria-labelledby={`connect-tab-${route}`}
        class="col-start-1 row-start-1 flex min-w-0 flex-col gap-items"
        in:crossIn
        out:crossOut
      >
        {#if route === "ssh"}
          <div class="flex flex-col gap-inside">
            <div class="flex items-center gap-items">
              <label for="connect-target" class="flex-none type-body text-tx"
                >{connectWords.reachItAt}</label
              >
              <div
                class="flex min-w-0 flex-1 motion-safe:data-shakes:animate-shake"
                data-shakes={shakes || undefined}
                onanimationend={() => {
                  shakes = false;
                }}
              >
                <Input
                  bind:ref={targetField}
                  id="connect-target"
                  data-autofocus
                  autocapitalize="off"
                  autocomplete="off"
                  spellcheck="false"
                  aria-describedby="connect-said"
                  aria-invalid={said ? "true" : undefined}
                  class="min-w-0 flex-1"
                  face="mono"
                  hint="subtle"
                  look="address"
                  placeholder="deploy@build-01.example.net"
                  value={connect.fields.target}
                  oninput={(event) =>
                    edit({ target: event.currentTarget.value })}
                  onkeydown={(event) => {
                    if (event.key === "Enter") {
                      addOverSsh().catch(() => undefined);
                    }
                  }}
                />
              </div>
              <!-- The port: "Port 22 ▾" until it is asked for, then its field in
                   the same cell, so nothing beside it moves. -->
              <span class="grid w-24 flex-none" data-box>
                {#if portOpen || connect.fields.port}
                  <Input
                    bind:ref={portField}
                    id="connect-port"
                    aria-label="Port"
                    inputmode="numeric"
                    autocomplete="off"
                    class="col-start-1 row-start-1 w-full"
                    field="number"
                    hint="subtle"
                    placeholder="22"
                    value={connect.fields.port}
                    oninput={(event) =>
                      edit({ port: event.currentTarget.value })}
                    onblur={() => {
                      portOpen = false;
                    }}
                  />
                {:else}
                  <button
                    type="button"
                    data-slot="port"
                    aria-label="Port 22. Change the port"
                    class={buttonVariants({
                      variant: "neutral",
                      class:
                        "mark-line col-start-1 row-start-1 w-full gap-inside type-body",
                    })}
                    onclick={() => {
                      // Its field takes focus in this press's own task. A
                      // frame later (`tick`, in async mode) it would take
                      // focus from wherever the person went in that frame,
                      // and what they typed next would land in the port.
                      flushSync(() => {
                        portOpen = true;
                      });
                      portField?.focus();
                    }}
                  >
                    <span class="num">Port 22</span>
                    <IconChevronDown
                      aria-hidden="true"
                      class="size-icon-16 text-tx-2"
                    />
                  </button>
                {/if}
              </span>
            </div>
            <p
              id="connect-said"
              aria-live="polite"
              class="m-0 min-h-lh ps-row-compact type-meta text-danger"
            >
              {said || refused}
            </p>
          </div>

          {#if noKey}
            <div data-slot="no-key" class="flex flex-col gap-items">
              <p class="m-0 type-body text-pretty text-tx">
                The hub has no SSH key yet. Make one on the hub's machine; this
                changes on its own once it exists.
              </p>
              <MonoWell
                copy="ssh-keygen -t ed25519"
                copyLabel="Copy ssh-keygen -t ed25519"
                label="The command that makes the hub's key"
                lines={["ssh-keygen -t ed25519"]}
              />
            </div>
          {:else}
            <div class="flex flex-col gap-items">
              <div class="mark-line flex items-center gap-items">
                <span class="type-body text-tx">Sign in</span>
                <span data-box
                  ><Choice
                    label="Sign in"
                    onchoose={(next) => {
                      connect.password = "";
                      cameFrom = connect.fields.signIn;
                      edit({ signIn: next });
                    }}
                    options={SIGN_INS}
                    value={connect.fields.signIn}
                  /></span
                >
              </div>
              {#if connect.fields.signIn === "password"}
                <PasswordField
                  id="connect-password"
                  label="The machine's password, for one sign-in"
                  onenter={() => {
                    addOverSsh().catch(() => undefined);
                  }}
                  placeholder={connect.passwordLost
                    ? connectWords.typeItAgain
                    : "Its password, used once"}
                />
              {:else if connect.fields.signIn === "by-hand" && connect.sshPublicKey}
                <div class="flex flex-col gap-inside">
                  <MonoWell
                    copy={connect.sshPublicKey}
                    copyLabel="Copy the hub's public key"
                    label="The hub's public key"
                    lines={keyLines}
                    rows={keyRows}
                  />
                  <p class="m-0 type-meta text-tx-2">
                    Put it in ~/.ssh/authorized_keys for {user}.
                  </p>
                </div>
              {/if}
            </div>
          {/if}

          <p class="m-0 type-meta text-tx-2">
            You can leave. The install carries on without you.
          </p>
          <Checklist />
          <!-- A disabled Add machine says why in words beside it. -->
          <div class={ACTS} data-sticky-foot>
            {#if noKey}
              <p
                id="connect-add-waits"
                data-slot="waits"
                class="m-0 min-w-0 type-meta text-pretty text-tx-2"
              >
                {connectWords.waitsForKey}
              </p>
            {/if}
            <Button
              aria-describedby={noKey ? "connect-add-waits" : undefined}
              class="flex-none"
              disabled={noKey}
              label={connectWords.addMachine}
              onclick={addOverSsh}
              {pending}
              pendingLabel="Adding…"
              {primary}
            />
          </div>
        {:else if hubAuth.listens === "here"}
          <OpenNetwork line={listensWords.commandNeedsIt} />
        {:else}
          <div class="flex flex-col gap-items">
            <p id="connect-reaches" class="m-0 type-body text-tx">
              {connectWords.reachesHubAt}
            </p>
            {#if reads === "failed" || reads === "none"}
              <div data-slot="no-address" class="flex items-start gap-items">
                <p
                  class={[
                    "m-0 min-w-0 flex-1 type-meta text-pretty",
                    reads === "failed" ? "text-danger" : "text-tx-2",
                  ]}
                  aria-live="polite"
                >
                  {#if reads === "failed"}
                    The hub's addresses couldn't be read: {connect.joinFailed} It
                    asks again on its own.
                  {:else}
                    {connectWords.noAddress}
                  {/if}
                </p>
                <TryAgain
                  reads
                  class="flex-none"
                  onclick={readAgain}
                  pending={rereading}
                  pendingLabel="Reading…"
                  size="sm"
                  variant="neutral"
                />
              </div>
            {:else}
              <!-- One pick of the hub's addresses (the kit's OptionGroup: its
                   rows lead with their radio mark, the arrows move between
                   them); a kind the hub has no address for keeps its row,
                   out of reach. -->
              <OptionGroup
                aria-labelledby="connect-reaches"
                layout="list"
                bind:value={
                  () => {
                    const picked = addresses.find(
                      (one) => one.address !== null && one.address === address
                    );
                    return picked ? [picked.kind] : [];
                  },
                  (next) => {
                    const picked = addresses.find(
                      (one) => one.kind === next[0]
                    );
                    if (picked?.address) {
                      edit({ address: picked.address });
                    }
                  }
                }
              >
                {#each addresses as row (row.kind)}
                  <OptionGroupItem
                    data-address={row.kind}
                    disabled={!row.address}
                    value={row.kind}
                  >
                    {#if row.address}
                      <!-- On a phone, where it works stands under the address. -->
                      <span
                        data-box
                        class={[
                          "flex min-w-0 flex-1",
                          phone.current ? "flex-col" : "items-center gap-items",
                        ]}
                      >
                        <span
                          class="min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap type-code text-tx"
                          >{row.address.replace(SCHEME, "")}</span
                        >
                        <Facts
                          class="min-w-0"
                          facts={[row.name, row.where]}
                          line="one"
                        />
                      </span>
                    {:else}
                      <!-- A missing kind keeps its row's shape: what is missing,
                           then why, where an address would stand. Until the
                           addresses are read nothing is missing: its name alone. -->
                      <span
                        data-box
                        class={[
                          "flex min-w-0 flex-1",
                          phone.current ? "flex-col" : "items-center gap-items",
                        ]}
                      >
                        <span
                          class="min-w-0 flex-1 overflow-clip text-ellipsis whitespace-nowrap type-label text-tx-2"
                          >{reads === "reading"
                            ? row.name
                            : row.missing[0]}</span
                        >
                        <span
                          class="min-h-lh min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-meta text-tx-2"
                          >{reads === "reading" ? "" : row.missing[1]}</span
                        >
                      </span>
                    {/if}
                  </OptionGroupItem>
                {/each}
              </OptionGroup>
            {/if}
          </div>
          <MonoWell
            label="The command to run on the machine"
            lines={[line || NO_LINE[reads]]}
          />
          <div class="flex flex-col gap-inside">
            <p class="m-0 type-meta text-tx-2">
              In a real terminal it may ask you questions there.
            </p>
            <p class="m-0 type-meta text-pretty text-tx-2">
              {connectWords.alreadyHasCawCo}
            </p>
          </div>
          <Checklist />
          {#if refused}
            <p class="m-0 type-meta text-danger" aria-live="polite">
              {refused}
            </p>
          {/if}
          <!-- A disabled Copy command says why in words beside it. -->
          <div class={ACTS} data-sticky-foot>
            {#if copyWaits}
              <p
                id="connect-copy-waits"
                data-slot="waits"
                class="m-0 min-w-0 type-meta text-pretty text-tx-2"
              >
                {copyWaits}
              </p>
            {/if}
            <!-- Both wordings stand in one cell, as wide as the wider, so the
                 button never changes width as the copy lands (The Steady Swap
                 Rule); the ellipsis breathes while the hub listens. -->
            <Button
              aria-describedby={copyWaits ? "connect-copy-waits" : undefined}
              aria-label={copied
                ? connectWords.copiedListeningLabel
                : commonWords.copyCommand}
              class="flex-none"
              data-copied={copied || undefined}
              disabled={!line || copied}
              onclick={copyCommand}
              {primary}
            >
              <span class="grid" data-box>
                <span
                  class={[
                    "col-start-1 row-start-1 transition-opacity duration-(--duration-base) ease-out",
                    copied && "opacity-0",
                  ]}>{commonWords.copyCommand}</span
                >
                <span
                  aria-hidden="true"
                  class={[
                    "col-start-1 row-start-1 transition-opacity duration-(--duration-base) ease-out",
                    !copied && "opacity-0",
                  ]}
                  >{connectWords.copiedListening}<span
                    class="breathe loops"
                    {@attach loopInStep}>…</span
                  ></span
                >
              </span>
            </Button>
          </div>
        {/if}
      </div>
    {/key}
  </div>
</div>
