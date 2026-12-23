<script lang="ts">
  /**
   * One account signing in: the provider's page is open in another tab, and
   * what this one needs is the code it gives (or gives it: a device code,
   * set large to be read across to a phone), or a key. Pasting is enough: a
   * code goes as it lands. What was refused stands under the field, which
   * keeps what was typed.
   */
  import { detach } from "@cawco/core/detach";
  import { accountsWords } from "@cawco/core/words/accounts";
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { onMount, tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { CopyButton } from "#lib/components/ui/copy-button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconArrowUpRight } from "#lib/icons.js";
  import { appear } from "#lib/platform/arrives.js";
  import { DeviceFlow } from "../accounts/device.svelte";
  import { SigninFlow } from "../accounts/signin.svelte";
  import { quotedScreen } from "../signin-screen";
  import type { SigningIn } from "./signing-in.svelte";

  let { signing, labelledby }: { signing: SigningIn; labelledby: string } =
    $props();

  const words = firstRunWords.signIn;
  const { flow } = $derived(signing);
  const paste = $derived(flow instanceof SigninFlow ? flow : null);
  const device = $derived(flow instanceof DeviceFlow ? flow : null);
  const problem = $derived(
    signing.problem === null ? null : quotedScreen(signing.problem)
  );
  /** The code was tried and refused: a new one is what puts it right. */
  const spent = $derived(paste !== null && paste.url === null);
  /** The way on, as the machine's sentence ends with it: said over it already. */
  const NEW_CODE = / Open the sign-in link again for a new code\.$/u;
  const uid = $props.id();

  let field = $state<HTMLInputElement | null>(null);
  /** The field takes the caret as it can be typed in: the person comes back from the other tab to paste. */
  const open = $derived(
    paste ? paste.url !== null && !signing.done : flow === null && !signing.done
  );
  $effect(() => {
    if (open) {
      field?.focus({ preventScroll: true });
    }
  });
  onMount(() => {
    const back = () => {
      if (open) {
        field?.focus({ preventScroll: true });
      }
    };
    addEventListener("focus", back);
    return () => removeEventListener("focus", back);
  });

  const left = $derived(
    device ? Math.max(0, device.expiresAt - device.now) : 0
  );
  const clock = $derived(
    accountsWords.device.countdown(
      Math.floor(left / 60_000),
      Math.floor((left % 60_000) / 1000)
    )
  );
  /** Enter sends what was typed, as the act does. */
  function enters(event: KeyboardEvent, send: () => Promise<void>) {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      detach(send(), "sign in");
    }
  }
  const FIELD =
    "w-full max-w-[24ch] border-0 border-b border-b-ui-3 bg-transparent px-0 py-items font-mono text-(length:--display-middle) leading-[1.2] text-tx caret-accent outline-none placeholder:text-tx-3 focus:border-b-tx-2 aria-invalid:border-b-danger disabled:opacity-50";
</script>

<div class="flex min-w-0 flex-col items-start gap-groups">
  {#if signing.done}
    <span class="sr-only" role="status">{words.done(signing.who)}</span>
  {:else if paste && paste.url}
    <input
      aria-describedby={problem ? `${uid}-problem` : undefined}
      aria-invalid={problem ? "true" : undefined}
      aria-labelledby={labelledby}
      autocapitalize="off"
      autocomplete="one-time-code"
      class={FIELD}
      disabled={paste.phase === "checking"}
      onkeydown={(event) => enters(event, () => paste.done())}
      onpaste={async () => {
        await tick();
        await paste.done();
      }}
      placeholder={accountsWords.signin.codePlaceholder}
      spellcheck="false"
      bind:this={field}
      bind:value={paste.code}
    />
    <Button
      href={paste.url}
      icon={IconArrowUpRight}
      label={words.openAgain}
      rel="noopener noreferrer"
      target="_blank"
      variant="neutral"
    />
  {:else if device?.phase === "waiting"}
    <p
      class="m-0 font-mono text-(length:--display) leading-none text-tx select-all"
    >
      <span class="sr-only">{accountsWords.device.said(device.code ?? "")}</span
      ><span aria-hidden="true">{device.code}</span>
    </p>
    <div class="flex flex-wrap items-center gap-items">
      <CopyButton text={device.code ?? ""} variant="neutral"
        >{accountsWords.device.copy}</CopyButton
      >
      <span
        class="mark-line flex items-center gap-items text-tx-2 type-meta num"
      >
        <LiveDot />
        <span>{accountsWords.device.enterWithin} {clock}</span>
      </span>
    </div>
  {:else if flow === null}
    <input
      aria-describedby={problem ? `${uid}-problem` : undefined}
      aria-invalid={problem ? "true" : undefined}
      aria-labelledby={labelledby}
      autocomplete="off"
      class={FIELD}
      disabled={signing.sending}
      onkeydown={(event) => enters(event, () => signing.sendKey())}
      placeholder={words.keyLabel}
      spellcheck="false"
      type="password"
      bind:this={field}
      bind:value={signing.key}
    />
  {/if}
  {#if device?.phase === "expired"}
    <p class="m-0 text-tx-2 type-body">{words.expired}</p>
  {/if}
  {#if problem && !signing.done}
    <div
      class="flex max-w-measure flex-col gap-items"
      id="{uid}-problem"
      role="alert"
      in:appear
    >
      <p class="m-0 text-pretty wrap-anywhere text-danger type-body">
        {spent ? words.spent : problem.sentence}
      </p>
      {#if spent}
        <p class="m-0 text-pretty wrap-anywhere text-tx-2 type-meta">
          {problem.sentence.replace(NEW_CODE, "")}
        </p>
      {/if}
      {#if problem.lines}
        <pre
          class="m-0 text-tx-2 type-code whitespace-pre-wrap wrap-anywhere">{problem.lines}</pre>
      {/if}
    </div>
  {/if}
</div>
