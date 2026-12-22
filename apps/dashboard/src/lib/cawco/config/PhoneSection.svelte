<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { listensWords } from "@cawco/core/words/listens";
  import type { Treaty } from "@elysia/eden";
  import { onMount } from "svelte";
  import SectionFrame from "#lib/cawco/config/SectionFrame.svelte";
  import SwitchField from "#lib/cawco/config/SwitchField.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import { hubAuth } from "#lib/cawco/hub-auth.svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import { IconPhone } from "#lib/icons.js";
  import { hub } from "#lib/platform/hub.js";
  import {
    failureClause,
    hubAsk,
    hubData,
    hubRefusal,
  } from "#lib/platform/hub-read.js";
  import { formatDistanceToNow } from "#lib/utils/time.js";

  /**
   * Pushes to the iOS app (push.ts in the hub). Devices register themselves
   * from the app; here each can be made quiet or removed, and sent a test.
   */
  const section = sectionOf("phone");
  const pairs = $derived(hubAuth.mode === "pairing");
  /** What stands between a phone and its first push, by what the hub asks of it. */
  const phoneLine = $derived.by(() => {
    if (hubAuth.listens === "here") {
      return listensWords.phoneFirst;
    }
    return pairs
      ? "Open the CawCo app, approve its code in Devices, and allow notifications."
      : "Open the CawCo app and allow notifications.";
  });

  /** A device as the hub lists it (`GET /api/push`). */
  type Device = Treaty.Data<typeof hub.api.push.get>["devices"][number];
  /** One device a test reached (`POST /api/push/test`). */
  type Outcome = Treaty.Data<typeof hub.api.push.test.post>["outcomes"][number];

  let devices = $state<Device[]>([]);
  let loaded = $state(false);
  let readError = $state<string | null>(null);

  let testing = $state(false);
  let outcomes = $state<Outcome[]>([]);
  let deviceError = $state<string | null>(null);

  async function read() {
    try {
      const answer = await hubData(hub.api.push.get());
      ({ devices } = answer);
      loaded = true;
    } catch (error) {
      readError = `Could not read the push settings: ${failureClause(error)}.`;
    }
  }

  async function test() {
    testing = true;
    deviceError = null;
    outcomes = [];
    const answer = await hubAsk(hub.api.push.test.post());
    if (answer.ok) {
      ({ outcomes } = answer.value);
      await read();
    } else {
      deviceError = hubRefusal(answer.refused).message;
    }
    testing = false;
  }

  async function setQuiet(device: Device, quiet: boolean) {
    deviceError = null;
    const answer = await hubAsk(
      hub.api.push.devices({ id: device.id }).put({ quiet })
    );
    if (answer.ok) {
      device.quiet = quiet;
    } else {
      deviceError = hubRefusal(answer.refused).message;
    }
  }

  async function forget(device: Device) {
    deviceError = null;
    const answer = await hubAsk(
      hub.api.push.devices({ id: device.id }).delete()
    );
    if (answer.ok) {
      devices = devices.filter((each) => each.id !== device.id);
    } else {
      deviceError = hubRefusal(answer.refused).message;
    }
  }

  /** One line per device the test reached. */
  const testLines = $derived(
    outcomes.map((outcome): { tone: "ok" | "bad"; text: string } => {
      if (outcome.status === 200) {
        return { tone: "ok", text: `${outcome.name}: sent.` };
      }
      if (outcome.pruned) {
        return {
          tone: "bad",
          text: `${outcome.name}: no longer registered. Removed until the app opens again.`,
        };
      }
      return {
        tone: "bad",
        text: `${outcome.name}: ${outcome.reason ?? (outcome.status ? `Cawrier answered ${outcome.status}` : "Cawrier not reached")}.`,
      };
    })
  );

  const platformName = (platform: string): string =>
    ({ ios: "iPhone", ipados: "iPad", macos: "Mac" })[platform] ?? platform;

  onMount(() => {
    detach(read(), "read");
  });
</script>

<SectionFrame problem={loaded ? null : readError} ready={loaded} {section}>
  <div data-slot="group" class="flex flex-col gap-items">
    <SectionHeader hue={section.hue} icon={IconPhone} label="Devices">
      {#snippet right()}
        <Button
          label="Send test push"
          onclick={test}
          pending={testing}
          pendingGlyph="sending"
          pendingLabel="Sending…"
          size="sm"
          variant="neutral"
        />
      {/snippet}
    </SectionHeader>
    <p data-slot="note" class="type-meta max-w-measure text-tx-2">
      A push names the session or task and nothing else; the app reads the rest
      from your hub.
    </p>
    {#each testLines as line, index (index)}
      <Unfold
        ><p
          data-slot="num"
          class="num mark-line type-body flex items-center mark-inside text-tx-2 tone-ok:text-tx"
          data-tone={line.tone}
        >
          <LiveDot
            data-slot="dot"
            size="row"
            status={line.tone === "ok" ? "done" : "failed"}
          />
          <span>{line.text}</span>
        </p></Unfold
      >
    {/each}
    {#if devices.length === 0}
      <!-- Where Caw can't start it, the way by hand (DESIGN.md, The Empty
           Starts Work Rule): the app registers here once notifications are
           allowed. It has a code to approve only while the hub requires
           paired devices. -->
      <EmptyState
        scene="phones"
        line={phoneLine}
        primary={pairs
          ? {
              href: "/config/devices",
              icon: sectionOf("devices").icon,
              label: "Open Devices",
            }
          : undefined}
        title="No phones yet"
      />
    {:else}
      <ul class="flex flex-col">
        {#each devices as device (device.id)}
          <!-- minmax(0, 1fr) auto auto, and minmax(0, 1fr) auto on a phone (the row's tracks) -->
          <li
            data-slot="device"
            class="grid grid-cols-(--device-cols) items-center gap-items not-first:border-t not-first:border-t-ui py-items max-phone:grid-cols-(--device-cols-phone)"
            style:--device-cols="minmax(0, 1fr) auto auto"
            style:--device-cols-phone="minmax(0, 1fr) auto"
          >
            <div data-slot="who" class="flex min-w-0 flex-col">
              <span data-slot="name" class="type-body text-tx"
                >{device.name}</span
              >
              <span
                data-num
                data-slot="meta"
                class="num type-meta wrap-anywhere text-tx-2"
                >{platformName(device.platform)}</span
              >
              <span
                data-num
                data-slot="meta"
                class="num type-meta wrap-anywhere text-tx-2 tone-bad:text-danger"
                data-tone={device.lastError ? "bad" : "ok"}
              >
                {#if device.lastError}
                  Last push refused: {device.lastError}
                {:else if device.lastSentAt}
                  Last push {formatDistanceToNow(new Date(device.lastSentAt))}
                {:else}
                  Registered
                  {formatDistanceToNow(new Date(device.registeredAt))}
                {/if}
              </span>
            </div>
            <SwitchField
              checked={device.quiet}
              hint={device.quiet ? "Sent nothing." : "Gets what needs you."}
              id={`quiet-${device.id}`}
              label="Quiet"
              onchange={(next) => setQuiet(device, next)}
            />
            <Button
              label="Remove"
              onclick={() => forget(device)}
              class="max-phone:col-start-2 max-phone:row-span-2 max-phone:row-start-1"
              size="sm"
              variant="ghost"
            />
          </li>
        {/each}
      </ul>
    {/if}
    {#if deviceError}
      <Unfold
        ><p
          class="type-meta wrap-anywhere whitespace-pre-wrap text-danger"
          role="alert"
        >
          {deviceError}
        </p></Unfold
      >
    {/if}
  </div>
</SectionFrame>
