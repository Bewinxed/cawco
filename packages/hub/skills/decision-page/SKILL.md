---
name: decision-page
description: "Writes a decision page in CawCo: decision cards, one question each, every option an action with what happens next if picked, your recommendation with its reason and doubt, written as an OpenUI Lang program and read back with artifact_read. The one way a choice work waits on reaches the person, Caw's included. Triggers when the person must pick a name, a policy, a scope, an approach, a behaviour or a small change to a real element before work goes on, or when asked for options that are not a whole design."
---

# Decision page

A decision page is an **interview**: one question per card, in the order the answers depend on each other, each answer an action with what happens next if they pick it, and your recommendation with its reason and your doubt. Each card is read cold, by someone who switches between many projects: it says what waits on it and what changed since they left, and the page shows where it comes from. The page holds only what is still open. A press on an option is the pick, kept at once; a second press clears it. A card is answered by a pick, a note, or a pin on it you replied to and resolved; once every card is answered their picks and notes reach you by themselves, and the page's Send only sends early.

The page is a **page** artifact whose source is a program in OpenUI Lang over CawCo's decision library: [LIBRARY.md](LIBRARY.md) holds every component, its arguments, the syntax and the revision rules. You write the program, never markup. The `show` skill's step 1 comes first; the page opens with `does: "pick"`. Each pick is kept by its decision's id, and a revision keeps every pick whose id it still has. In a project the program is committed to `decisions/<name>/page.oui`; a decision's `after` naming another page's decision (`page#id`) links the two pages. A Send decides a project's page: the hub writes `decisions/<name>/record.json` and `log.md` from the picks (what was chosen, who settled it and why, the note), so read `log.md` for why a page was decided.

A choice about how one element of a screen looks or reads, on a screen with an artifact the person can open, is no card: it is `artifact_ask` on that artifact, which asks it on the element itself in the live preview.

Every other choice work waits on is a card here, so it is in the Decisions tab, in the record, and something work can wait on: a page of one card (or a few, for one topic), and in a project's Caw thread a one-card page whose card the reply names by its link. A question whose options are small changes to real elements (a size, a placement, one control's look) on no screen the person can open is a card too, each option the element live in a `Preview`. A design judged whole (a screen, a direction, one design or several) is on the design graph (the `show` skill).

## The card

- **What waits** (`stopped`, `goesOn`): what is stopped until they pick, and what carries on, a sentence each ("The migration is stopped.", "Tests keep running.").
- **Since** (`since`): one or two sentences, written while your context is fresh: what they asked for, and only what changed or surprised you since ("You asked for no double charges. Since then 41 invoices turned up stuck half-sent.").
- **Question**: the choice and what raised it, in the person's plain words, ending in "?" ("Three releases went out unread this week: who may approve one?").
- **Options**: 2–5 real answers, around five at most; split a bigger choice into two cards. Each Option's label is the action ("Hold them"), and its `next` one sentence of what happens next if they pick it, its downside in that sentence where the options differ: "Finishes today; a customer may be charged twice." An option that can't be undone, or reaches people beyond their machines, is `irreversible`. What every option shares is said once, in `since` or the question. An Option's `cost` and `builds` are left from older pages: pass null.
- **One Recommended**: the option you would pick is `recommended`, one at most, the Decision's `why` is one sentence naming the fact that makes it right (a number, a limit, what breaks), and its `doubt` is what you are unsure of that would change it. The card shows them after that option's label, so the why never names the option again.
- **Pick plus note**: the card gives both. Leave the Decision's `note` out and its button reads "Add a note"; when the pick needs a particular note, give `note` a noun phrase the button finishes ("a reason for the rollback").
- **The same facts for every option**: each `next` answers the same question in the same units, the Recommended option's downside included; two options differ in one thing, said in each side's `next`.
- **A stable order**: options stand in their own order (today first, small to large).
- **Say what it changes**: the question or the `why` says what the pick changes; mark the option that stands today `current`. A card that depends on an earlier pick names that pick ("With Astro picked, …").
- **Words first**: the question and each `next` carry the meaning; media shows it. Name an icon in words ("Attach"). Write in the person's own language: any script's letters, digits and punctuation pass. The house face, Source Sans 3, draws arrows, dashes, × ≠ ≤ ≥, ✓ ✗ and ⌘ ⌥ ⌃, but not ↩ ↵ ✕ ⎋ or any emoji: write "Return" or "Escape", for the hub refuses a program holding a sign Source Sans 3 lacks.

**Media is words, a diagram, a picture or the real element live.** A `Diagram` (a Mermaid `stateDiagram-v2`, each edge labelled by what the person does) goes in each option when the options differ in a sequence of states their words leave hard to follow. A picture that is no UI (a generated image, a logo, a photograph) is an `Image`: a file beside page.oui or a `generate_image` result by its absolute path. A drawing of what is no screen is a `Canvas`. An option that changes a real element is a `Preview` of the design graph story that mounts the element with that option, so the person sees and operates the real thing in the card.

**Fixes from the person's pins** are shown where they pinned: a page is revised with `artifact_update`, and each pin answered in its own thread with what changed (`comment_reply`).

## Decision rules

Every Decision names its `kind`, the 9th argument, then `since`, `doubt`, `stopped` and `goesOn`: `Decision("cache", "CI waits four minutes on downloads: where do builds cache?", [disk, s3], "Disk is free.", [], [], false, null, "approach", "You asked for builds under two minutes. Downloads take four.", "I have not measured a cold disk.", "The CI move is stopped.")`. The kinds are listed in your instructions (`Kinds:`).

`artifact_create` and `artifact_update` answer where each card went: to the person, to a member in Decision rules that settles it (Caw, the advisor, common practice, an agent they added), or to you. A member that can't be reached sends the card to the person, and the line says why. On a card that is yours, call `settle({ card: "<page>#<card>", option, why, sources })`: the pick is kept as yours, and the person can pick again. Wait on the card (`waitsOn: "<page>#<card>"` on a plan step or task) and build once it settles.

A card's pick enters three ways: the person's own press, `settle` by the member Decision rules name, and `record_pick` from his own words.

## His words elsewhere answer a card

When a pin of his on the page, or a message he typed to a session of the project, names one option or plainly approves it ("the second is fine", "go with the cache on disk"), record it: `record_pick({ card: "<page>#<card>", options, pin | message, quote })`. `pin` is the pin's id or handle (`comment_read`); `message` is a `find` hit's ref with `by: "person"`; `quote` is the words that answer the card, copied as he wrote them. The hub checks the words are his and keeps the pick as his; the card shows "Picked from your comment: “…”" until he picks otherwise. A question, a doubt, a condition or a new idea is answered, and reopens the card in step 7.

## Steps

1. **List the open choices.** Read the project's prior decisions first: each decided page's `decisions/<name>/log.md` (`folder_read` in a project); build on what they settled and name it in the `why` of any card that rests on it. One Decision per choice the person must make that those decisions, the brief, the code and the design system leave open, each decision and option with a lowercase id that will not change (`row-density`, `quiet`). Done when every open question has a card with what waits on it, its since, its question, its options each an action with its `next`, and one recommended with its reason and doubt.
2. **Order them.** The choice others hang on comes first, and each later card names it in `after`. A card whose options change with an earlier answer waits off the page until that answer is in. Done when every card's `after` names only cards above it.
3. **Make the media** a card needs: a `Diagram` in the program; a picture beside page.oui or by its absolute path; a canvas (`artifact_create` with `kind: "canvas"`, `does: "draw"`) shown with `Canvas`; for options that change a real element, one design graph of it with a story per option (the `design-graph` skill), each option's media `Preview("<graph id>", caption, ["<its story>"])`. The page draws each story's component in its card, as it stands in the app: a menu opens where it would there. A story names `parameters.viewport` when what the person judges is a whole screen, or a layout at a width; every other option's story, its meta included, names none. Done when every Image names its file, every Canvas and Preview the id `artifact_create` answered, and every Preview's story draws.
4. **Write the program.** Read LIBRARY.md whole, then write `root = Decisions(…)` first, each Decision after it, its Options and its media; decisions that belong together go in a Section. With pictures beside it, write it as `page.oui` in a work folder of your own; without a shell (a project's Caw), write `decisions/<name>/page.oui` with `folder_write` and name pictures by their absolute paths. Done when every id is set, every statement is reachable from root, and the table below passes.
5. **Publish.** `artifact_create({ kind: "page", name, title, does: "pick", ask, pick, program })` (or `dir` with your work folder in place of `program`; Caw: `kind`, `name`, `title`, `does`, `ask` and `pick` only). A component outside the library is dropped and named in `dropped`. Read the page as the person will see it: `artifact_read` with `png` at 600 and at 390. Done when the answer carries the page's `id`, its `decisions` and `opened: true` (a quick page: `why` says it waits in the composer), `dropped` is empty, and at 1440×790 and 390×844 each card's options are in view together with its question.
6. **Read the answers.** End your turn. When every card is answered (or they send early), you hear "The page … has new responses since N": call `artifact_read` with that `id` and `since`. Woken by anything else (a pin, after a compaction), read `open_items` first: every question you and your delegates put to them, with each card's pick, note or none. Pass the `seq` it names as `since` next time. Sort each card:
   - **A pick**: it stands; a note with it shapes how you build it, and anything it asks is answered.
   - **A pin or a message of his that plainly answers it**: `record_pick`, then treat it as a pick.
   - **A note, no pick**: answer the note first in your reply with what it asks for (the fact, the source, the measurement). A note that plainly approves one option is that option's pick; say so. Any other note reopens the card for step 7.
   - **Nothing**: the card stays open.

   Close each answered card you acted on: `question_close({ question: <its link>, as: "taken", why: <what they decided> })`, or `as: "withdrawn"` with what superseded it. Done when every card is sorted, every note has its answer, and `open_items` lists none of this page's answered cards.
7. **Ask again in place.** `artifact_update` with the `id` and `statements`: only the statements that change, merged by name (LIBRARY.md, Edit Mode), and a new `ask` for a new round. Revise each reopened card under its own id so it answers the note; add the cards the answers unlocked; take from the root the cards whose choice is made and built, with the losing options' canvases (`artifact_delete`). Done when every reopened card answers its note and the page holds only open cards and cards decided this round.
8. **Make the build wait on its card.** File the work that builds what the page decides as a task that waits on each card it rests on: `task_create({ …, waits_on: ["<page>#<card>"] })`, or `task_link` on a task already filed. Dispatch starts no attempt until each card is answered. Done when every build of this page's choices waits on its cards.

## Before you show it

Each row refuses the page until it is fixed.

| Refuse | Fix |
| --- | --- |
| A design judged whole (a screen, a direction), or a wireframe, a mockup or a screenshot standing for a real element | The design graph (the `show` skill), the pick made there; a small change to a real element is a `Preview` of its story |
| One design under a yes or no | Its design graph to judge (the `show` skill); a one-way door is `ask` |
| A `look` card about an element of a screen with an artifact the person can open | `artifact_ask` on the screen's artifact, each option the value the element takes |
| Any other `look` card with an option lacking a picture | Every option an `Image`, a `Canvas` or a `Preview` of the element live; media every option shares goes once in the Decision's media |
| A card with no question | The choice in the person's plain words, ending in "?" |
| An option setting `cost` or `builds` | Both null; the downside in `next`, the work there too where it should sway the pick |
| Two Recommended on one card | One, with its `why` |
| "Today" frames that aren't a real option | Today as an option the person can keep, with its own `next` |
| Legends | Every mark explained in its option's `next` |
| Size or id captions ("99% of 272×101", "tsk-142") | A caption of what the person judges, or none |
| Media outside a card | Each picture an option's media or its card's |
| More than one card for a choice already made | One card per choice; a made one leaves the root once built |

## An HTML page

When the person decides by placing or operating something rather than picking an option, the page is HTML on the kit beside this file (`kit/`, checked with `scripts/preview.mjs` and `scripts/record.mjs`, which share `scripts/mockup.mjs`): [RECIPES.md](RECIPES.md), "When a page is HTML".
