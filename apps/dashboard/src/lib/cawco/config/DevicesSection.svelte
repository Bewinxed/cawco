<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * Who may run the fleet (hub hub-auth.ts): the one setting, "Require
   * paired devices", which a new hub begins with on, or, while the hub
   * answers on its own computer alone, the way to open it to the person's
   * other devices (OpenNetwork); where those open it; the paired devices,
   * each removable; and what waits on the person: devices asking to pair,
   * machines waiting to be admitted (also in Needs you).
   *
   * Turning it on or off asks first, in place, and says plainly what each
   * other device will see: nobody is locked out by surprise.
   *
   * And what every screen of yours shows: "Hide secrets in Find" (hub
   * find-secrets.ts), on unless you turn it off, kept at the hub so a reload
   * and every other device read the same.
   */
  import type { FindSettings } from "@cawco/core/find";
  import type { OwnerDevice } from "@cawco/core/hub-auth";
  import { browserFeelWords } from "@cawco/core/words/browser-feel";
  import { findSecretWords } from "@cawco/core/words/find-secrets";
  import { listensWords } from "@cawco/core/words/listens";
  import { onMount } from "svelte";
  import SectionFrame from "#lib/cawco/config/SectionFrame.svelte";
  import SwitchField from "#lib/cawco/config/SwitchField.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import MonoWell from "#lib/cawco/connect/MonoWell.svelte";
  import {
    answerMachine,
    answerPairing,
    hubAuth,
    readAuth,
    setPairingRequired,
  } from "#lib/cawco/hub-auth.svelte.js";
  import OpenNetwork from "#lib/cawco/OpenNetwork.svelte";
  import { network, readNetwork } from "#lib/cawco/open-network.svelte.js";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import {
    IconClock,
    IconGlobe,
    IconLaptop,
    IconLock,
    IconSearch,
  } from "#lib/icons.js";
  import {
    cawLoop,
    setCawLoop,
    setSound,
    sound,
  } from "#lib/platform/feel.svelte.js";
  import { hub } from "#lib/platform/hub.js";
  import {
    failureClause,
    failureWords,
    hubData,
    hubDone,
  } from "#lib/platform/hub-read.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";

  const primary = claimPrimary();

  const section = sectionOf("devices");
  const HUE = section.hue;

  let devices = $state<OwnerDevice[]>([]);
  let current = $state<string | null>(null);
  let loaded = $state(false);
  let readError = $state<string | null>(null);
  /** The change the person is about to confirm, if any. */
  let confirming = $state<"on" | "off" | null>(null);
  let saving = $state(false);
  let problem = $state<string | null>(null);
  /** A pairing, machine or device answer on its way, by its key. */
  let busy = $state<string | null>(null);

  const required = $derived(hubAuth.mode === "pairing");
  /** The hub answers on its own computer alone. */
  const here = $derived(hubAuth.listens === "here");

  async function read() {
    try {
      await readAuth();
      ({ devices, current } = await hubData(hub.api.devices.get()));
      loaded = true;
    } catch (error) {
      readError = `Could not read the paired devices: ${failureClause(error)}.`;
    }
  }

  /** "Hide secrets in Find", as the hub keeps it for every screen; null until read. */
  let hideSecrets = $state<boolean | null>(null);
  let findProblem = $state<string | null>(null);
  let findSaving = $state(false);

  async function readFind() {
    try {
      const answer = await hubData(hub.api.find.settings.get());
      ({ hideSecrets } = answer);
    } catch (error) {
      findProblem = findSecretWords.unread(failureClause(error));
    }
  }

  async function setHideSecrets(next: boolean) {
    findSaving = true;
    findProblem = null;
    try {
      const answer = await hubData(
        hub.api.find.settings.put({
          hideSecrets: next,
        } satisfies FindSettings)
      );
      ({ hideSecrets } = answer);
    } catch (error) {
      findProblem = failureWords(error);
    } finally {
      findSaving = false;
    }
  }

  async function confirm() {
    if (!confirming) {
      return;
    }
    saving = true;
    problem = null;
    try {
      await setPairingRequired(confirming === "on");
      confirming = null;
      await read();
    } catch (error) {
      problem = failureWords(error);
    } finally {
      saving = false;
    }
  }

  async function act(key: string, work: () => Promise<void>) {
    busy = key;
    problem = null;
    try {
      await work();
      await read();
    } catch (error) {
      problem = failureWords(error);
    } finally {
      busy = null;
    }
  }

  async function remove(device: OwnerDevice) {
    await act(`device:${device.id}`, () =>
      hubDone(hub.api.devices({ id: device.id }).delete())
    );
  }

  const KINDS: Record<OwnerDevice["kind"], string> = {
    browser: "Browser",
    app: "CawCo app",
    cli: "Command line",
  };

  onMount(() => {
    detach(read(), "read");
    detach(readFind(), "readFind");
    detach(readNetwork(), "readNetwork");
  });
</script>

{#snippet openedAt()}
  {#if network.addresses?.length === 0}
    <p class="type-body text-pretty text-tx">{listensWords.noNetwork}</p>
  {:else if network.addresses?.length}
    <p class="type-body text-tx">{listensWords.openAt}</p>
    {#each network.addresses as address (address.url)}
      <div class="max-w-measure">
        <MonoWell
          copy={address.url}
          copyLabel={`${listensWords.copyAddress} ${address.url}`}
          label={address.label}
          lines={[address.url]}
        />
      </div>
    {/each}
  {/if}
{/snippet}

<SectionFrame problem={loaded ? null : readError} ready={loaded} {section}>
  {#if here}
    <div data-slot="group" class="flex flex-col gap-items">
      <SectionHeader hue={HUE} icon={IconLock} label={listensWords.group} />
      <OpenNetwork line={listensWords.here} />
    </div>
  {:else if hubAuth.alwaysPairs}
    <!-- Open to its networks, and paired always: where other devices open it, with no switch. -->
    <div data-slot="group" class="flex flex-col gap-items">
      <SectionHeader hue={HUE} icon={IconLock} label={listensWords.group} />
      {@render openedAt()}
    </div>
  {:else}
    <div data-slot="group" class="flex flex-col gap-items">
      <SectionHeader hue={HUE} icon={IconLock} label="Pairing" />
      <!-- The switch shows the change while it is confirmed, and goes back on Cancel. -->
      <SwitchField
        checked={confirming === null ? required : confirming === "on"}
        disabled={saving || confirming !== null}
        hint={required
          ? "On: the fleet answers paired devices and admitted machines. Anything else sees a code to approve."
          : "Off: every device on your network reaches the fleet, as it does now."}
        id="require-paired-devices"
        label="Require paired devices"
        onchange={(next) => {
          confirming = next ? "on" : "off";
        }}
      />
      {#if confirming === "on"}
        <Unfold
          ><div>
            <div
              class={elevatedVariants({
                look: "inset",
                class: "flex max-w-measure flex-col gap-items",
              })}
            >
              <p data-slot="lead" class="type-body text-tx">
                Require paired devices? From the moment you confirm:
              </p>
              <ul
                class="type-body flex list-disc flex-col gap-inside ps-groups text-tx-2"
              >
                <li>This browser is the first paired device.</li>
                <li>
                  The machines connected now are admitted and keep running their
                  sessions.
                </li>
                <li>
                  Every other browser, and the CawCo app on your phone, shows a
                  code until you approve it here or in Needs you. Each address a
                  browser opens the dashboard at pairs once.
                </li>
                <li>
                  A new machine waits until you admit it on the Machines list.
                </li>
                <li>
                  Each run of <code class="type-code text-tx"
                    >cawco connections</code
                  >, <code class="type-code text-tx">relay</code> or
                  <code class="type-code text-tx">jev</code> asks you to approve it
                  once.
                </li>
                <li>Sessions keep their tools.</li>
              </ul>
              <div class="flex justify-end gap-items">
                <Button
                  disabled={saving}
                  label="Cancel"
                  onclick={() => {
                    confirming = null;
                  }}
                  size="sm"
                  variant="ghost"
                />
                <Button
                  {primary}
                  label="Require paired devices"
                  onclick={confirm}
                  pending={saving}
                  pendingLabel="Pairing this browser…"
                  size="sm"
                />
              </div>
            </div>
          </div></Unfold
        >
      {:else if confirming === "off"}
        <Unfold
          ><div>
            <div
              class={elevatedVariants({
                look: "inset",
                class: "flex max-w-measure flex-col gap-items",
              })}
            >
              <p data-slot="lead" class="type-body text-tx">
                Stop requiring paired devices? Every device on your network
                reaches the fleet again. The paired devices and machine keys are
                forgotten: turning it on again starts from the device that does.
              </p>
              <div class="flex justify-end gap-items">
                <Button
                  disabled={saving}
                  label="Cancel"
                  onclick={() => {
                    confirming = null;
                  }}
                  size="sm"
                  variant="ghost"
                />
                <Button
                  label="Stop requiring paired devices"
                  onclick={confirm}
                  pending={saving}
                  pendingLabel="Stopping…"
                  size="sm"
                  variant="grant"
                />
              </div>
            </div>
          </div></Unfold
        >
      {/if}
      {#if required}
        {@render openedAt()}
      {/if}
    </div>
  {/if}

  <div data-slot="group" class="mt-sections flex flex-col gap-groups">
    <SectionHeader hue={HUE} icon={IconGlobe} label={browserFeelWords.group} />
    <SwitchField
      checked={sound.on}
      id="browser-sound"
      label={browserFeelWords.sound}
      onchange={setSound}
    />
    <SwitchField
      checked={cawLoop.on}
      id="browser-caw-loop"
      label={browserFeelWords.cawLoop}
      onchange={setCawLoop}
    />
  </div>

  <div data-slot="group" class="mt-sections flex flex-col gap-items">
    <SectionHeader hue={HUE} icon={IconSearch} label={findSecretWords.group} />
    <SwitchField
      checked={hideSecrets ?? true}
      disabled={hideSecrets === null || findSaving}
      hint={(hideSecrets ?? true)
        ? findSecretWords.settingOn
        : findSecretWords.settingOff}
      id="hide-secrets-in-find"
      label={findSecretWords.setting}
      onchange={setHideSecrets}
    />
    {#if findProblem}
      <Unfold
        ><p
          class="type-meta wrap-anywhere whitespace-pre-wrap text-danger"
          role="alert"
        >
          {findProblem}
        </p></Unfold
      >
    {/if}
  </div>

  {#if required && (hubAuth.requests.length > 0 || hubAuth.waiting.length > 0)}
    <Unfold
      ><div data-slot="group" class="mt-sections flex flex-col gap-items">
        <SectionHeader hue={HUE} icon={IconClock} label="Waiting for you" />
        <!-- In a narrow list the answers take a line of their own under who asks. -->
        <ul class="@container/waiting flex flex-col">
          {#each hubAuth.requests as request (request.userCode)}
            <li
              data-slot="row"
              class="flex items-center gap-items py-items @max-phone/waiting:flex-wrap not-first:border-t not-first:border-ui"
            >
              <div data-slot="who" class="flex min-w-0 flex-1 flex-col">
                <span data-slot="name" class="type-body text-tx"
                  >{request.name}</span
                >
                <Facts data-num data-slot="meta" figures="tabular">
                  <span
                    >Code <span data-slot="code" class="type-code text-tx"
                      >{request.userCode}</span
                    ></span
                  >
                  {#if request.address}<span>{request.address}</span>{/if}
                  <span>asked {formatDistanceToNow(new Date(request.at))}</span>
                </Facts>
                <span
                  data-slot="meta"
                  class="type-meta wrap-anywhere text-tx-2"
                >
                  Approve only if this is the code on the device in front of
                  you.
                </span>
              </div>
              <div class="flex-none @max-phone/waiting:basis-full">
                <ActRow
                  likely={{
                    "aria-label": `Approve ${request.name}, code ${request.userCode}`,
                    disabled: busy !== null,
                    label: "Approve",
                    onclick: () =>
                      act(`pair:${request.userCode}`, () =>
                        answerPairing(request.userCode, true)
                      ),
                    pending: busy === `pair:${request.userCode}`,
                  }}
                  other={{
                    "aria-label": `Deny ${request.name}, code ${request.userCode}`,
                    disabled: busy !== null,
                    label: "Deny",
                    onclick: () =>
                      act(`pair:${request.userCode}`, () =>
                        answerPairing(request.userCode, false)
                      ),
                  }}
                />
              </div>
            </li>
          {/each}
          {#each hubAuth.waiting as machine (machine.machineId)}
            <li
              data-slot="row"
              class="flex items-center gap-items py-items @max-phone/waiting:flex-wrap not-first:border-t not-first:border-ui"
            >
              <div data-slot="who" class="flex min-w-0 flex-1 flex-col">
                <span data-slot="name" class="type-body text-tx"
                  >{machine.hostname ?? machine.machineId}</span
                >
                <Facts
                  data-num
                  data-slot="meta"
                  figures="tabular"
                  facts={[
                    "Machine",
                    machine.platform,
                    machine.address,
                    `waiting ${formatDistanceToNow(new Date(machine.since))}`,
                  ]}
                />
              </div>
              <div class="flex-none @max-phone/waiting:basis-full">
                <ActRow
                  likely={{
                    "aria-label": `Admit ${machine.hostname ?? machine.machineId}`,
                    disabled: busy !== null,
                    label: "Admit",
                    onclick: () =>
                      act(`machine:${machine.machineId}`, () =>
                        answerMachine(machine.machineId, true)
                      ),
                    pending: busy === `machine:${machine.machineId}`,
                  }}
                  other={{
                    "aria-label": `Deny ${machine.hostname ?? machine.machineId}`,
                    disabled: busy !== null,
                    label: "Deny",
                    onclick: () =>
                      act(`machine:${machine.machineId}`, () =>
                        answerMachine(machine.machineId, false)
                      ),
                  }}
                />
              </div>
            </li>
          {/each}
        </ul>
      </div></Unfold
    >
  {/if}

  {#if required}
    <Unfold
      ><div data-slot="group" class="mt-sections flex flex-col gap-items">
        <SectionHeader hue={HUE} icon={IconLaptop} label="Paired devices" />
        <ul class="flex flex-col">
          {#each devices as device (device.id)}
            <li
              data-slot="row"
              data-devices
              class="flex items-center gap-items py-items not-first:border-t not-first:border-ui"
            >
              <div data-slot="who" class="flex min-w-0 flex-1 flex-col">
                <span data-slot="name" class="type-body text-tx"
                  ><Facts tone="inherit">
                    <span>{device.name}</span>
                    {#if device.id === current}<span class="text-tx-2"
                        >this browser</span
                      >{/if}
                  </Facts></span
                >
                <Facts
                  data-num
                  data-slot="meta"
                  figures="tabular"
                  facts={[
                    KINDS[device.kind],
                    `paired ${formatDistanceToNow(new Date(device.createdAt))}`,
                    device.lastUsedAt &&
                      `last used ${formatDistanceToNow(new Date(device.lastUsedAt))}`,
                    device.lastAddress,
                  ]}
                />
              </div>
              <Button
                aria-label="Remove {device.name}"
                disabled={busy !== null || devices.length === 1}
                label="Remove"
                onclick={() => remove(device)}
                pending={busy === `device:${device.id}`}
                size="sm"
                variant="ghost"
              />
            </li>
          {/each}
        </ul>
        {#if devices.length === 1}
          <p
            data-slot="note"
            class="type-meta max-w-measure wrap-anywhere text-tx-2"
          >
            The only paired device stays until you pair another or turn pairing
            off, so the fleet always has someone who can approve.
          </p>
        {/if}
      </div></Unfold
    >
  {/if}

  {#if problem}
    <Unfold
      ><p
        class="type-meta mt-groups wrap-anywhere whitespace-pre-wrap text-danger"
        role="alert"
      >
        {problem}
      </p></Unfold
    >
  {/if}
</SectionFrame>
