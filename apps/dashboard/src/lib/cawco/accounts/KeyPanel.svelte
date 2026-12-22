<script lang="ts">
  /**
   * A key account's key, typed once and relayed by the hub to the machines
   * ticked (it never keeps it): one password field with a reveal toggle, a
   * box per machine (an offline one can't take it), and Send key. What each
   * machine made of it stands on its row; the field empties once it is sent.
   * With one machine (the account page's popover) there is nothing to tick.
   *
   * An Antigravity key method says Connect (`connect`); Agent Platform takes
   * no key at all (`keyless`), only the machines, each connected on its own
   * gcloud credentials, and waits on its Google Cloud place (`ready`).
   */
  import type { AccountJoined } from "@cawco/core/accounts";
  import { accountsWords } from "@cawco/core/words/accounts";
  import { untrack } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import { sendAccountKey } from "#lib/cawco/stores/accounts.svelte.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconEye, IconEyeClosed, IconWarningTriangle } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import {
    type AccountMachine,
    machineName,
    machineOnline,
  } from "./model.svelte";

  const claim = claimPrimary();

  let {
    account,
    machines,
    onjoined,
    onsent,
    primary = true,
    connect = false,
    keyless = false,
    ready = true,
  }: {
    /** The account's id, making it first where the setup has not yet. */
    account: () => Promise<string>;
    machines: AccountMachine[];
    /** The key came out as an account the hub already had: it is that account's now. */
    onjoined?: (joined: AccountJoined) => void;
    /** The key landed on at least one machine. */
    onsent?: () => void;
    /** Send key is the step's primary; once a key is on a machine, Continue is. */
    primary?: boolean;
    /** An Antigravity key method: its press says Connect. */
    connect?: boolean;
    /** No key to type: the machines alone are connected (Agent Platform). */
    keyless?: boolean;
    /** Whatever the press needs besides the key is given. */
    ready?: boolean;
  } = $props();

  const words = accountsWords.key;
  const id = $props.id();
  let key = $state("");
  let shown = $state(false);
  let sending = $state(false);
  let problem = $state<string | null>(null);
  const ticked = new SvelteSet<string>(
    untrack(() =>
      machines.filter(machineOnline).map((machine) => machine.machineId)
    )
  );
  /** What each machine made of the last key sent there. */
  const results = new SvelteMap<
    string,
    { ok: true } | { ok: false; why: string }
  >();
  const one = $derived(machines.length === 1);
  const targets = $derived(
    machines.filter(
      (machine) =>
        machineOnline(machine) && (one || ticked.has(machine.machineId))
    )
  );

  /** Whether the press has all it needs: a key (none for a keyless one), its other fields, a machine. */
  const sendable = $derived(
    ready && (keyless || key.trim() !== "") && targets.length > 0
  );
  const sendWords = $derived(
    connect
      ? {
          label: words.connect,
          pending: words.connecting,
          done: words.connected,
        }
      : { label: words.send, pending: words.sending, done: words.sent }
  );

  async function send() {
    if (sending || !sendable) {
      return;
    }
    sending = true;
    problem = null;
    try {
      const accountId = await account();
      const { machines: answers } = await sendAccountKey(
        accountId,
        keyless ? undefined : key.trim(),
        targets.map((machine) => machine.machineId)
      );
      key = "";
      for (const answer of answers) {
        if ("error" in answer) {
          results.set(answer.machineId, { ok: false, why: answer.error });
        } else if (answer.result.state === "signed-in") {
          results.set(answer.machineId, { ok: true });
          if (answer.result.joined) {
            onjoined?.(answer.result.joined);
          }
        } else {
          results.set(answer.machineId, {
            ok: false,
            why:
              answer.result.state === "mismatch"
                ? words.otherKey
                : words.notTaken,
          });
        }
      }
      if (
        answers.some(
          (answer) => "result" in answer && answer.result.state === "signed-in"
        )
      ) {
        onsent?.();
      }
    } catch (error) {
      problem = failureWords(error);
    } finally {
      sending = false;
    }
  }
</script>

{#snippet outcome(machineId: string)}
  {const result = $derived(results.get(machineId))}
  {#if result?.ok}
    <span
      data-slot="ok"
      class="mark-line type-meta inline-flex items-center mark-inside text-tx"
      ><LiveDot size="md" status="done" /><span>{sendWords.done}</span></span
    >
  {:else if result}
    <span
      data-slot="bad"
      class="mark-line type-meta inline-flex items-center mark-inside text-danger"
      ><IconWarningTriangle
        aria-hidden="true"
        class="size-icon-16 flex-none"
      /><span>{result.why}</span></span
    >
  {/if}
{/snippet}

<form
  data-slot="keys"
  class="flex min-w-0 flex-col gap-groups"
  onsubmit={(event) => {
    event.preventDefault();
    send();
  }}
>
  {#if !keyless}
    <InputGroup.Root>
      <InputGroup.Input
        aria-label={words.label}
        autocomplete="off"
        id="{id}-key"
        placeholder={words.placeholder}
        spellcheck="false"
        type={shown ? "text" : "password"}
        bind:value={key}
      />
      <InputGroup.Addon align="inline-end">
        <InputGroup.Button
          aria-label={shown ? words.hide : words.show}
          aria-pressed={shown}
          onclick={() => {
            shown = !shown;
          }}
          size="icon-xs"
        >
          {#if shown}
            <IconEyeClosed />
          {:else}
            <IconEye />
          {/if}
        </InputGroup.Button>
      </InputGroup.Addon>
    </InputGroup.Root>
  {/if}

  {#if !one}
    <ul
      data-slot="machines"
      aria-label={words.machines}
      class="m-0 flex list-none flex-col p-0"
    >
      {#each machines as machine (machine.machineId)}
        {const online = $derived(machineOnline(machine))}
        <li
          class="flex min-h-control-md flex-wrap items-center justify-between gap-x-items gap-y-inside not-first:border-t not-first:border-t-ui"
        >
          <span
            data-slot="pick"
            data-off={!online || undefined}
            class="group flex min-w-0 items-center gap-items"
          >
            <Checkbox
              disabled={!online}
              id="{id}-{machine.machineId}"
              bind:checked={
                () => online && ticked.has(machine.machineId),
                (on) => {
                  if (on) {
                    ticked.add(machine.machineId);
                  } else {
                    ticked.delete(machine.machineId);
                  }
                }
              }
            />
            <label
              class="type-label truncate text-tx group-data-off:text-tx-2"
              for="{id}-{machine.machineId}">{machineName(machine)}</label
            >
          </span>
          <span
            data-slot="result"
            class="type-meta inline-flex items-center gap-inside text-tx-2"
          >
            {#if !online}
              <span
                class="type-meta inline-flex items-center gap-inside text-tx-2"
                >{words.offline}</span
              >
            {:else}
              {@render outcome(machine.machineId)}
            {/if}
          </span>
        </li>
      {/each}
    </ul>
  {/if}

  <div data-slot="send" class="flex flex-wrap items-center gap-items">
    <Button
      disabled={!sendable}
      label={sendWords.label}
      pending={sending}
      pendingLabel={sendWords.pending}
      size="sm"
      type="submit"
      primary={primary ? claim : undefined}
    />
    {#if one && machines[0]}
      <span
        data-slot="result"
        class="type-meta inline-flex items-center gap-inside text-tx-2"
        >{@render outcome(machines[0].machineId)}</span
      >
    {/if}
  </div>
  {#if problem}
    <p
      data-slot="bad"
      class="type-meta inline-flex items-center gap-inside text-danger"
      role="alert"
    >
      {problem}
    </p>
  {/if}
</form>
