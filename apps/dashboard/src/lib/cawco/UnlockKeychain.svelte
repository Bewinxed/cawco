<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import type { AuthState } from "@cawco/core/session-messages";
  import { unhandled } from "@cawco/core/unhandled";
  import { configurePage } from "@cawco/core/words/configure";
  import { machineWords } from "@cawco/core/words/machine";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  /**
   * Unlocks a Mac's login keychain from here.
   *
   * macOS binds the login keychain to the Aqua session. When it is locked, every
   * credential read on that machine fails with `errSecInteractionNotAllowed`,
   * the daemon reports `unreadable-credentials`, and every turn on that machine
   * answers "Not logged in". The fix is one command — but a fleet tool whose
   * answer is "go and open a terminal on the other machine" has stopped being a
   * fleet tool, so it is asked for here and relayed down the tunnel.
   *
   * It opens under the machine's row, in the page (DESIGN.md, The Open Page
   * Rule): nothing elsewhere breaks while the password is typed, so nothing
   * else is held. Cancel or Escape puts it away.
   *
   * The password is sent, used, and dropped. It is not stored here, not kept in
   * the store, and not written anywhere on the way.
   */
  import { IconKey } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { crossIn, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import { didntAnswer } from "./hub/control";
  import MachineAuthStatus from "./MachineAuthStatus.svelte";
  import type { Machine } from "./stores/board.svelte";
  import { machineControl } from "./stores/machines";
  import { TRY_AGAIN } from "./unanswered";

  const primary = claimPrimary();

  let {
    machine,
    open = $bindable(false),
  }: { machine: Machine; open?: boolean } = $props();

  /**
   * Where it is: the password form, the machine unlocking and checking,
   * what it answered, or the form again with why it failed.
   */
  type Phase =
    | { kind: "password" }
    | { kind: "working" }
    | { kind: "done"; state: AuthState }
    | { kind: "error"; message: string };

  let phase = $state<Phase>({ kind: "password" });
  let password = $state("");
  /**
   * Which submit an answer belongs to: an answer that lands after the reader
   * put it away and opened it again is dropped.
   */
  let attempt = 0;
  /** The height the form's view stood at when sent, held while it works. */
  let held = $state(0);
  const id = $props.id();

  const SAID: Record<AuthState, { title: string; body: string }> = $derived({
    authenticated: {
      title: machineWords.unlocked(machine.hostname),
      body: `New sessions on ${machine.hostname} can read its accounts' logins again.`,
    },
    unauthenticated: {
      title: `No account is signed in on ${machine.hostname}`,
      body: `${machine.hostname} unlocked, but no Claude account is signed in there. Add one in ${configurePage("accounts")} and sign it in there.`,
    },
    "unreadable-credentials": {
      title: machineWords.cantReadLogins(machine.hostname),
      body: `${machine.hostname} unlocked, but its accounts' logins still cannot be read.`,
    },
  });

  // Each opening starts from the form: the last answer is dropped.
  let shown = false;
  $effect.pre(() => {
    if (!open) {
      shown = false;
      return;
    }
    if (shown) {
      return;
    }
    shown = true;
    attempt += 1;
    phase = { kind: "password" };
    password = "";
  });

  async function unlock(
    event: SubmitEvent & { currentTarget: HTMLFormElement }
  ) {
    event.preventDefault();
    if (!password) {
      return;
    }
    attempt += 1;
    const mine = attempt;
    // The form's parent is the view the status replaces.
    held = event.currentTarget.parentElement?.offsetHeight ?? held;
    phase = { kind: "working" };
    const sent = password;
    // Cleared the moment it has been sent, whatever the answer will be.
    password = "";
    try {
      const read = await machineControl(machine.machineId, "unlockKeychain", [
        sent,
      ]);
      if (mine === attempt) {
        switch (read.kind) {
          case "answered":
            phase = read.value
              ? { kind: "done", state: read.value }
              : {
                  kind: "error",
                  message: machineWords.loginsUnsaid(machine.hostname),
                };
            break;
          case "unanswered":
            phase = {
              kind: "error",
              message: didntAnswer(machine.machineId, read, {
                outcome: "whether the keychain unlocked is not known",
                again: TRY_AGAIN,
              }),
            };
            break;
          default:
            unhandled("read", read);
        }
      }
    } catch (error) {
      if (mine === attempt) {
        phase = {
          kind: "error",
          message: failureWords(error),
        };
      }
    }
  }

  const close = () => {
    open = false;
  };

  /** In view as it opens, and Escape inside it puts it away. */
  function arrive(node: HTMLElement) {
    const frame = requestAnimationFrame(() => bringIntoView(node));
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    node.addEventListener("keydown", onEscape);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("keydown", onEscape);
    };
  }

  const view = $derived(
    phase.kind === "working" || phase.kind === "done" ? "status" : "form"
  );
</script>

{#if open}
  <Unfold
    ><section
      data-slot="unlock"
      aria-labelledby="{id}-title"
      class="min-w-0 px-items py-inside"
      {@attach arrive}
    >
      <div
        class={elevatedVariants({ look: "inset", class: "relative grid" })}
        data-slot="tile"
      >
        {#key view}
          <div
            class="flex flex-col gap-items"
            style:min-height={phase.kind === "working"
              ? `${held}px`
              : undefined}
            in:crossIn
            out:crossOut
          >
            {#if phase.kind === "working" || phase.kind === "done"}
              <MachineAuthStatus
                onclose={close}
                outcome={phase}
                said={SAID}
                titleId="{id}-title"
                working={{
                  title: `Unlocking ${machine.hostname}…`,
                  step: `Unlocking the login keychain and checking ${machine.hostname} can read its credentials`,
                }}
              />
            {:else}
              <div class="flex flex-col gap-inside">
                <p
                  data-slot="title"
                  class="mark-line m-0 flex items-center mark-inside type-label text-tx"
                  id="{id}-title"
                >
                  <IconKey class="size-icon-16 text-needs" />
                  <span>Unlock {machine.hostname}</span>
                </p>
                <p data-slot="body" class="m-0 type-meta text-pretty text-tx-2">
                  Its login keychain is locked, so Claude Code there cannot read
                  its credentials. This is the macOS login password for that
                  machine.
                </p>
              </div>

              <form class="flex flex-col gap-groups" onsubmit={unlock}>
                <Input
                  aria-describedby={phase.kind === "error"
                    ? `${id}-error`
                    : `${id}-note`}
                  aria-invalid={phase.kind === "error" ? "true" : undefined}
                  aria-label={machineWords.loginPasswordFor(machine.hostname)}
                  autocomplete="current-password"
                  placeholder={machineWords.loginPasswordFor(machine.hostname)}
                  type="password"
                  bind:value={password}
                  {@attach (node) => {
                    requestAnimationFrame(() => node.focus());
                  }}
                />

                {#if phase.kind === "error"}
                  <p
                    class="m-0 type-meta text-danger"
                    id="{id}-error"
                    role="alert"
                  >
                    {phase.message}
                  </p>
                {:else}
                  <p
                    data-slot="body"
                    class="m-0 type-meta text-pretty text-tx-2"
                    id="{id}-note"
                  >
                    Sent over your tunnel to that machine, used once, and not
                    stored anywhere.
                  </p>
                {/if}

                <div class="flex justify-end gap-items">
                  <Button
                    onclick={close}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Cancel
                  </Button>
                  <Button
                    {primary}
                    disabled={!password}
                    size="sm"
                    type="submit"
                  >
                    Unlock
                  </Button>
                </div>
              </form>
            {/if}
          </div>
        {/key}
      </div>
    </section></Unfold
  >
{/if}
