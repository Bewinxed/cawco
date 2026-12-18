<script lang="ts" module>
  /** The questions a story opens: one alone, or several waiting. */
  export type Asks =
    "look" | "headline" | "button" | "cancel" | "walk" | "gone";
</script>

<script lang="ts">
  /**
   * A question on a preview of the screen it is about (tsk-699, shaping):
   * a project's own page (pricing-page-fixture), alone at the graph's
   * width as the preview shows a project's page, the asked element lit on
   * it and the question floating beside it (QuestionFloat). The frame holds
   * its floats itself (`data-layer-frame`), so the float stands in the
   * frame as it stands in the preview, and the page scrolls in it.
   *
   * The questions are the agent's, written here as it would write them:
   * which colour the Studio plan's badge is (each badge shown, side by
   * side); which headline opens the page (shown side by side only where
   * each fits at its own size, else switched on the page);
   * what the Studio plan's button says (judged in its card, switched in
   * place); what Cancel plan does (nothing to show: words); a walk of three
   * over the plan's badge, the line under the headline and Change plan;
   * and the period the plans open on, once its switch is gone.
   */
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import { ownBlock } from "@cawco/core/element-asks";
  import { elementAskWords } from "@cawco/core/words/element-asks";
  import { untrack } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import PricingPage, {
    BADGE_LOOKS,
    badgeLook,
    TODAY,
  } from "./pricing-page-fixture.svelte";
  import QuestionFloat from "./QuestionFloat.svelte";
  import { type Question, QuestionWalk } from "./questions.svelte";

  let {
    asks = "headline",
    answered = [],
    trying = {},
    next = 0,
    again = 0,
  }: {
    asks?: Asks;
    /** Presses of the dial that answers the open question and moves to the next, as his Pick does. */
    next?: number;
    /** Presses of Play again: the walk starts over. */
    again?: number;
    /** What he already picked, in the walk's order. */
    answered?: string[];
    /** What an asked element wears as he tries it, by its key. */
    trying?: Record<string, string>;
  } = $props();

  /** The story's page is this document's: an asked element wears what the walk says (pricing-page-fixture), and is scrolled here. */
  const walk = new QuestionWalk({
    wear: () => undefined,
    show: (question) => {
      const at = document.querySelector(question.anchor);
      if (at) {
        bringIntoView(at, { at: "third", behavior: "instant" });
      }
    },
    scrollBy: (question, by, smooth) =>
      document
        .querySelector(question.anchor)
        ?.closest("[data-ask-page]")
        ?.scrollBy({ top: by, behavior: smooth ? "smooth" : "instant" }),
    picked: () => undefined,
    // The story's page asks again as Play again starts it over.
    away: () => walk.begin([]),
  });

  /** What a question on the element keyed `about` stands on. */
  const on = (about: string) => {
    const anchor = `[data-ask-key="${about}"]`;
    return {
      about,
      anchor,
      block: () => {
        const element = document.querySelector(anchor);
        return element ? ownBlock(element) : null;
      },
    };
  };

  const LOOK: Question = {
    ...on("studio-badge-look"),
    shape: "pictures",
    question: "Which colour should the Studio plan's badge be?",
    choices: [
      { value: BADGE_LOOKS[0], name: "Coral", recommended: true },
      { value: BADGE_LOOKS[1], name: "Green" },
      { value: BADGE_LOOKS[2], name: "Plain" },
    ],
    picture: badge,
  };

  const HEADLINE: Question = {
    ...on("hero-headline"),
    shape: "pictures",
    question: "Which headline should open the pricing page?",
    choices: [
      { value: TODAY.headline, name: "Chasing" },
      { value: "Get paid for work you've already done", name: "Getting paid" },
      { value: "Send it. We'll chase it.", name: "Short" },
    ],
    picture: headline,
  };

  const BUTTON: Question = {
    ...on("studio-cta"),
    shape: "inPlace",
    question: "What should the Studio plan's button say?",
    line: "Solo and Agency keep Start free trial.",
    choices: [
      { value: TODAY.studioCta, name: "Start free trial" },
      { value: "Try Studio free", name: "Try Studio free", recommended: true },
      { value: "Start 14 days free", name: "Start 14 days free" },
    ],
  };

  const CANCEL: Question = {
    ...on("cancel-plan"),
    shape: "words",
    question: "What should Cancel plan do when it's pressed?",
    choices: [
      {
        value: "ask",
        name: "Ask why, then cancel",
        recommended: true,
        line: "One question with five reasons. The plan ends with the period.",
      },
      {
        value: "pause",
        name: "Offer a pause first",
        line: "Billing stops for up to three months, or they cancel anyway.",
      },
      {
        value: "now",
        name: "Cancel straight away",
        line: "The plan ends with the period. No questions.",
      },
    ],
  };

  const BADGE: Question = {
    ...on("studio-badge"),
    shape: "inPlace",
    question: "What should the Studio plan's badge say?",
    choices: [
      { value: TODAY.badge, name: TODAY.badge },
      { value: "Most popular", name: "Most popular" },
      { value: "Best for teams", name: "Best for teams" },
    ],
  };

  const LINE: Question = {
    ...on("hero-line"),
    shape: "inPlace",
    question: "Which line should go under the headline?",
    choices: [
      { value: TODAY.line, name: "Reminders" },
      {
        value:
          "Clients get a polite reminder every week until they pay. Try any plan free for 14 days.",
        name: "Weekly reminders",
      },
    ],
  };

  const CHANGE: Question = {
    ...on("change-plan"),
    shape: "words",
    question: "Where should Change plan take them?",
    choices: [
      {
        value: "plans",
        name: "The plans on this page",
        line: "It scrolls up to the three plans, their own marked.",
      },
      {
        value: "dialog",
        name: "A dialog with the plans",
        line: "They choose without leaving their settings.",
      },
    ],
  };

  const PERIOD: Question = {
    about: "billing-switch",
    anchor: '[data-ask-place="plans"]',
    shape: "words",
    question: "Which billing period should the plans show first?",
    gone: elementAskWords.gone("the Monthly and Yearly switch above the plans"),
    choices: [
      { value: "monthly", name: "Monthly", line: "$12, $29 and $79 a month." },
      {
        value: "yearly",
        name: "Yearly",
        line: "Two months free, billed once a year.",
      },
    ],
  };

  const ASKS: Record<Asks, readonly Question[]> = {
    look: [LOOK],
    headline: [HEADLINE],
    button: [BUTTON],
    cancel: [CANCEL],
    walk: [BADGE, LINE, CHANGE],
    gone: [PERIOD],
  };

  // A story's questions open afresh, every element wearing what it wears
  // today, or what he is trying.
  $effect(() => {
    const list = ASKS[asks];
    const picked = [...answered];
    const tried = { ...trying };
    // Play again starts the walk over.
    const round = again;
    untrack(() => walk.begin(list, picked, tried));
    return () => round;
  });

  // Next question: the move to the next one, as his press on Pick makes it.
  let nexts = untrack(() => next);
  $effect(() => {
    if (next !== nexts) {
      nexts = next;
      untrack(() => walk.pick());
    }
  });
</script>

{#snippet headline(text: string)}
  <!-- The headline as the page sets it, at its own size. -->
  <span class="type-kpi text-balance text-center">{text}</span>
{/snippet}

{#snippet badge(look: string)}
  <!-- The badge as the page sets it, in that colour. -->
  <Badge variant={badgeLook(look)}
    ><span>{walk.wornBy("studio-badge", TODAY.badge)}</span></Badge
  >
{/snippet}

<!-- The frame is the preview: its floats stand in it, over the page,
     which scrolls under them. -->
<div
  class="relative h-dvh w-dvw overflow-clip fold-flat contain-layout"
  data-layer-frame
>
  <div class="h-full overflow-y-auto fold-room-0 ground-here" data-ask-page>
    <PricingPage billingSwitch={asks !== "gone"} {walk} />
  </div>
  <QuestionFloat {walk} />
</div>
