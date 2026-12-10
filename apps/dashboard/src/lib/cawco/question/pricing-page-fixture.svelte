<script lang="ts" module>
  import type { BadgeVariant } from "#lib/components/ui/badge/index.js";

  /** The page's words as the project ships them today. */
  export const TODAY = {
    headline: "Invoices that chase themselves",
    line: "Send an invoice, and Tallyhouse reminds the client until it's paid. Every plan starts with 14 days free.",
    badge: "Most teams pick this",
    studioCta: "Start free trial",
    /** The Studio badge's colour: the brand's coral. */
    badgeLook: "brand",
  };

  /** The colours the Studio badge may take, by the badge's own looks. */
  export const BADGE_LOOKS = [
    "brand",
    "done",
    "default",
  ] as const satisfies readonly BadgeVariant[];

  /** A colour a question offers, as the badge takes it. */
  export const badgeLook = (value: string): BadgeVariant =>
    BADGE_LOOKS.find((look) => look === value) ?? "brand";
</script>

<script lang="ts">
  /**
   * A project's own screen, as the preview shows it (tsk-699's stories):
   * the pricing page of Tallyhouse, a made-up invoicing tool for small
   * studios, and the billing part of its settings under it, mocked whole
   * here. It is the screen a user's agent is building and asks about: each
   * element a question may be about carries its key (`data-ask-key`), wears
   * what the open question has it wear (QuestionWalk `wornBy`) and
   * is lit while it is asked (QuestionFloat's ring); each place a gone
   * element stood in carries its name (`data-ask-place`).
   */
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import type { QuestionWalk } from "./questions.svelte";

  /**
   * A plan card's own act: each card of the plans carries it, so it yields,
   * and the first card standing that holds it draws the primary (ui/button
   * primary-seat).
   */
  const primary = claimPrimary({ yields: true });

  let {
    billingSwitch = true,
    walk,
  }: {
    /** The page still has its Monthly and Yearly switch. */
    billingSwitch?: boolean;
    /** The questions asked on it: what each asked element wears. */
    walk: QuestionWalk;
  } = $props();
  const wornBy = (key: string, today: string) => walk.wornBy(key, today);

  const PLANS = [
    {
      name: "Solo",
      price: "$12",
      line: "For one person billing a handful of clients.",
      features: ["Unlimited invoices", "Card and bank payments", "1 seat"],
      key: null,
    },
    {
      name: "Studio",
      price: "$29",
      line: "For small teams that bill by the hour.",
      features: ["Everything in Solo", "Time tracking", "Up to 5 seats"],
      key: "studio-cta",
    },
    {
      name: "Agency",
      price: "$79",
      line: "For agencies with retainers and many clients.",
      features: ["Everything in Studio", "Client portals", "Up to 20 seats"],
      key: null,
    },
  ] as const;

  let period = $state(["monthly"]);

  /** What an element a question may be about carries: its key. */
  const askedAs = (key: string) => ({ "data-ask-key": key });
</script>

<div class="flex min-w-0 flex-col gap-space-8 px-space-6 py-space-8">
  <header
    class="flex flex-col items-center gap-space-3 text-center"
    data-ask-place="top"
  >
    <span class="type-label text-accent">Tallyhouse</span>
    <h1
      class="m-0 rounded-sm type-kpi text-balance"
      {...askedAs("hero-headline")}
    >
      {wornBy("hero-headline", TODAY.headline)}
    </h1>
    <p
      class="m-0 max-w-measure rounded-sm type-body text-pretty text-tx-2"
      {...askedAs("hero-line")}
    >
      {wornBy("hero-line", TODAY.line)}
    </p>
  </header>

  <section class="flex flex-col items-center gap-space-4">
    <div
      class="flex w-full max-w-desk flex-wrap items-baseline justify-between gap-space-4 px-space-4"
    >
      <h2 class="m-0 type-title" data-ask-place="plans">Plans</h2>
      {#if billingSwitch}
        <div class="rounded-md" {...askedAs("billing-switch")}>
          <OptionGroup aria-label="Billing period" bind:value={period}>
            <OptionGroupItem value="monthly">Monthly</OptionGroupItem>
            <OptionGroupItem value="yearly"
              >Yearly, 2 months free</OptionGroupItem
            >
          </OptionGroup>
        </div>
      {/if}
    </div>
    <div
      class="grid w-full max-w-desk grid-cols-1 gap-space-4 phone:grid-cols-3"
    >
      {#each PLANS as plan (plan.name)}
        <article
          class={elevatedVariants({
            look: "panel",
            class: "flex min-w-0 flex-col gap-space-3",
          })}
        >
          <div class="flex min-w-0 items-baseline justify-between gap-space-2">
            <h3 class="m-0 type-title">{plan.name}</h3>
            {#if plan.key}
              <!-- The badge's words and its colour are each asked about:
                   its colour on the box round it, which hugs it. -->
              <span
                class="inline-flex rounded-sm"
                {...askedAs("studio-badge-look")}
              >
                <Badge
                  variant={badgeLook(
                    wornBy("studio-badge-look", TODAY.badgeLook)
                  )}
                  {...askedAs("studio-badge")}
                  ><span>{wornBy("studio-badge", TODAY.badge)}</span></Badge
                >
              </span>
            {/if}
          </div>
          <p class="m-0 type-body text-tx-2">
            <span class="type-kpi text-tx">{plan.price}</span> a month
          </p>
          <p class="m-0 type-body text-pretty text-tx-2">{plan.line}</p>
          <ul class="m-0 flex list-none flex-col gap-space-1 p-0 type-body">
            {#each plan.features as feature (feature)}
              <li>{feature}</li>
            {/each}
          </ul>
          {#if plan.key}
            <Button
              {...askedAs(plan.key)}
              class="mt-auto"
              label={wornBy(plan.key, TODAY.studioCta)}
              seat={primary}
            />
          {:else}
            <Button class="mt-auto" label={TODAY.studioCta} variant="neutral" />
          {/if}
        </article>
      {/each}
    </div>
  </section>

  <section
    class={elevatedVariants({
      look: "panel",
      class: "mx-auto flex w-full max-w-desk flex-col gap-space-3",
    })}
    data-ask-place="billing"
  >
    <h2 class="m-0 type-title">Your plan</h2>
    <p class="m-0 type-body text-tx-2">
      Studio, $29 a month. Renews on 14 January 2027.
    </p>
    <div class="flex flex-wrap gap-space-2">
      <Button
        {...askedAs("change-plan")}
        label="Change plan"
        variant="neutral"
      />
      <Button
        {...askedAs("cancel-plan")}
        label="Cancel plan"
        variant="neutral"
      />
    </div>
  </section>
</div>
