<script lang="ts">
  /**
   * One account: its tile and nickname (empty, it goes by its email), where
   * it is signed in, its colour, and, where CawCo reads its provider's
   * limits, whether a strategy may fall back to it and the share of its
   * week past which no new work is placed on it. Save writes what changed;
   * Remove asks first, saying the machines it signs out of and how many of
   * its sessions move to another account; a refusal (a machine that did
   * not sign it out) is the hub's sentence.
   */
  import type { Account } from "@cawco/core/accounts";
  import { detach } from "@cawco/core/detach";
  import { accountsWords as words } from "@cawco/core/words/accounts";
  import { untrack } from "svelte";
  import { keepDraft } from "#lib/cawco/config/drafts.svelte.js";
  import { EditorQuestion } from "#lib/cawco/config/EditorFooter.svelte";
  import EditorFrame from "#lib/cawco/config/EditorFrame.svelte";
  import EditorSection from "#lib/cawco/config/EditorSection.svelte";
  import {
    type AccountFields,
    EDITOR_FIELDS,
  } from "#lib/cawco/config/editors/editor-fields.js";
  import SwitchField from "#lib/cawco/config/SwitchField.svelte";
  import TitleInput from "#lib/cawco/config/TitleInput.svelte";
  import {
    accountRemoval,
    accountsStore,
    deleteAccount,
    patchAccount,
  } from "#lib/cawco/stores/accounts.svelte.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { IconPalette, IconServer, IconUsage } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { appear } from "#lib/platform/motion/curves.svelte.js";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { accountMark, markColour } from "../mark";
  import AccountMachines from "./AccountMachines.svelte";
  import {
    harnessWords,
    machineName,
    machinesFor,
    nameOf,
    providerLimits,
    signinState,
  } from "./model.svelte";
  import ProviderMark from "./ProviderMark.svelte";
  import Swatches from "./Swatches.svelte";

  let { account }: { account: Account } = $props();

  const saved = (): AccountFields => ({
    nickname: account.label ?? "",
    hue: account.hue,
    neverBackup: account.neverBackup,
    reserve: account.reservePct === null ? "" : String(account.reservePct),
    sessionReserve:
      account.sessionReservePct === null
        ? ""
        : String(account.sessionReservePct),
  });
  let fields = $state<AccountFields>(untrack(saved));
  const dirty = $derived(JSON.stringify(fields) !== JSON.stringify(saved()));
  const kept = keepDraft(
    page.url.pathname,
    EDITOR_FIELDS.account,
    () => (dirty ? $state.snapshot(fields) : null),
    (stored: AccountFields) => {
      fields = stored;
    }
  );
  const limits = $derived(providerLimits(account.provider));

  /** A floor as the hub takes it: a whole percentage, null for none, undefined when it doesn't read. */
  const floorOf = (field: string): number | null | undefined => {
    const text = field.trim();
    if (text === "") {
      return null;
    }
    const n = Number(text);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n : undefined;
  };
  /** The week's floor (core `Account.reservePct`). */
  const reservePct = $derived(floorOf(fields.reserve));
  /** The 5-hour window's floor (core `Account.sessionReservePct`). */
  const sessionReservePct = $derived(floorOf(fields.sessionReserve));
  const floorsRead = $derived(
    reservePct !== undefined && sessionReservePct !== undefined
  );

  let saving = $state(false);
  let deleting = $state(false);
  let refused = $state<string | undefined>(undefined);

  async function save() {
    if (saving || reservePct === undefined || sessionReservePct === undefined) {
      return;
    }
    saving = true;
    refused = undefined;
    try {
      await patchAccount(account.id, {
        label: fields.nickname.trim() || null,
        hue: fields.hue,
        ...(limits
          ? { neverBackup: fields.neverBackup, reservePct, sessionReservePct }
          : {}),
      });
      kept.drop();
    } catch (error) {
      refused = failureWords(error);
    } finally {
      saving = false;
    }
  }

  function cancel() {
    kept.drop();
    detach(goto("/config/accounts"), "goto");
  }

  async function askRemove() {
    // The machines signed in to it are what the removal reaches: named.
    const signins = accountsStore.accounts?.signins ?? [];
    const on = machinesFor(account.provider)
      .filter(
        (machine) =>
          signinState(signins, account.id, machine.machineId) === "signed-in"
      )
      .map(machineName);
    // And the sessions on it: how many move to another account.
    const sessions = await accountRemoval(account.id);
    const moves =
      sessions && sessions.moving + sessions.staying > 0
        ? [words.editor.removeSessions(sessions.moving, sessions.staying)]
        : [];
    await question.ask({
      title: words.editor.removeTitle(nameOf(account)),
      body: [
        words.editor.removeBody(on, harnessWords(account.provider)),
        ...moves,
      ],
      confirmLabel: words.editor.remove,
      destructive: true,
      pendingLabel: words.editor.removing,
      run: async () => {
        deleting = true;
        try {
          await deleteAccount(account.id);
          kept.drop();
          await goto("/config/accounts");
        } finally {
          deleting = false;
        }
      },
    });
  }

  /** Remove asks in this editor's own footer. */
  const question = new EditorQuestion();
</script>

<EditorFrame
  canSave={dirty && floorsRead}
  deleteLabel={words.editor.remove}
  {deleting}
  failed={refused !== undefined}
  oncancel={cancel}
  ondelete={askRemove}
  onsubmit={save}
  {question}
  saveLabel={words.editor.save}
  {saving}
  title={nameOf(account)}
>
  {#snippet tile()}
    <ProviderMark provider={account.provider} />
  {/snippet}
  {#snippet header()}
    <TitleInput
      label={words.editor.nickname}
      placeholder={account.label ? words.editor.nickname : nameOf(account)}
      bind:value={fields.nickname}
    />
    {#if refused}
      <p class="type-meta text-danger" role="alert" in:appear>
        {refused}
      </p>
    {/if}
  {/snippet}

  <EditorSection
    hue="var(--color-label-cyan)"
    icon={IconServer}
    label={words.editor.machines}
  >
    <AccountMachines {account} />
  </EditorSection>

  <EditorSection
    hue={markColour(accountMark(fields.hue))}
    icon={IconPalette}
    label={words.editor.looks}
  >
    <Swatches bind:value={fields.hue} />
  </EditorSection>

  {#if limits}
    <EditorSection
      hue="var(--color-label-orange)"
      icon={IconUsage}
      label={words.editor.limits}
    >
      <SwitchField
        id="never-backup"
        label={words.editor.neverBackup}
        bind:checked={fields.neverBackup}
      />
      <div class="flex flex-wrap items-center gap-space-3 pt-space-2 text-tx">
        <label for="reserve">{words.editor.reserve}</label>
        <!-- The figure and its unit hold together on one line. -->
        <span
          class="inline-flex flex-none items-center gap-space-3 whitespace-nowrap"
        >
          <Input
            data-field
            aria-describedby={reservePct === undefined
              ? "reserve-line"
              : undefined}
            aria-invalid={reservePct === undefined ? "true" : undefined}
            class="flex-none"
            field="number"
            id="reserve"
            inputmode="numeric"
            bind:value={fields.reserve}
          />
          <span>{words.editor.reserveUnit}</span>
        </span>
        <label for="session-reserve">{words.editor.sessionReserve}</label>
        <span
          class="inline-flex flex-none items-center gap-space-3 whitespace-nowrap"
        >
          <Input
            data-field
            aria-describedby={sessionReservePct === undefined
              ? "reserve-line"
              : undefined}
            aria-invalid={sessionReservePct === undefined ? "true" : undefined}
            class="flex-none"
            field="number"
            id="session-reserve"
            inputmode="numeric"
            bind:value={fields.sessionReserve}
          />
          <span>{words.editor.sessionReserveUnit}</span>
        </span>
      </div>
      {#if !floorsRead}
        <p class="type-meta text-danger" id="reserve-line" in:appear>
          {words.editor.reserveInvalid}
        </p>
      {/if}
    </EditorSection>
  {/if}
</EditorFrame>
