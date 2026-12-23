<script lang="ts">
  /**
   * One account signing in, under the request it is for: the provider's page
   * is open in another tab. In a browser on the agent's own computer,
   * approving it there is all it takes, and this waits; in any other, it
   * asks for the code that page gives (or gives it one: a device code, set
   * large to be read across to a phone), or a key. Pasting is enough: a code
   * goes as it lands. What was refused stands under the field, which keeps
   * what was typed.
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

  let {
    signing,
    labelledby,
    waits,
  }: {
    signing: SigningIn;
    labelledby: string;
    /** The request over this starts once it is done. */
    waits: boolean;
  } = $props();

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
  const AGAIN = / Open the sign-in link again(?: for a new code)?\.$/u;
  const uid = $props.id();

  let field = $state<HTMLInputElement | null>(null);
  /** The field takes the caret as it can be typed in: the person comes back from the other tab to paste. */
  const open = $derived(
    paste ? paste.url !== null && !paste.waits : flow === null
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
    "type-code first-code w-full max-w-first-code border-0 border-b border-b-ui-3 bg-transparent px-0 py-items text-tx caret-accent outline-none placeholder:text-tx-3 aria-invalid:border-b-danger disabled:opacity-50";
</script>

<div class="flex min-w-0 flex-col items-start gap-groups">
  {#if paste && (paste.waits || (paste.phase === "opening" && !paste.url))}
    <p
      class="mark-line m-0 flex items-center gap-items text-tx-2 type-body motion-safe:animate-ns-sec"
      role="status"
    >
      <LiveDot />
      <span>{waits ? words.startsOnceApproved : words.waiting}</span>
    </p>
    {#if paste.waits && paste.url}
      <div
        class="flex flex-wrap items-center gap-items motion-safe:animate-ns-sec"
      >
        <Button
          href={paste.url}
          icon={IconArrowUpRight}
          label={words.openAgain}
          rel="noopener noreferrer"
          target="_blank"
          variant="neutral"
        />
        <Button
          href={paste.byCode ?? undefined}
          label={words.useCode}
          onclick={() => paste.useCode()}
          rel="noopener noreferrer"
          target="_blank"
          variant="ghost"
        />
      </div>
    {/if}
  {:else if paste?.url}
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
    <p class="type-code first-code-shown m-0 text-tx select-all">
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
  {#if problem}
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
          {problem.sentence.replace(AGAIN, "")}
        </p>
      {/if}
      {#if problem.lines}
        <pre
          class="m-0 text-tx-2 type-code whitespace-pre-wrap wrap-anywhere">{problem.lines}</pre>
      {/if}
    </div>
  {/if}
</div>
