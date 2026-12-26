---
name: show
description: "Routes what opens in the person's panel: names what they do there (judge, pick, try, draw), the one-line ask and the title, then the primitive and the skill that builds it. Triggers before any artifact_create, when asked to show, mock up, demo or preview something or to use the design graph, and when a choice, a judgement or a flow needs the person. Load before design-graph, design-explore, screen or decision-page."
---

# Show

The person's panel is where they act. Every artifact opens for one act of theirs; answer that act before you build, and the rest follows from it.

The **design graph** is what `artifact_create` opens for `kind: "component"`: the real component or screen mounted live from a states file, or a design folder the hub runs. The person operates it, views it at every width and in both schemes, tunes its dials and pins what reads wrong. Every design they judge, a piece or a whole screen, is on the design graph.

## The three parts of a design graph

This is the one split for everything the person judges on the graph; `design-graph` and `design-explore` build to it.

- **Top bar: `directions`** are the choices. Two or more answers to one brief, each the args it sets over one states file, flipped in place; the person picks with the head's Pick, read back as `artifact_read`'s `picked`. Directions there only to compare, like Before and New, where the ask is to look and pin, open with `pick: "none"`: the switch between them stays, and nothing is asked or recommended. Where the difference lives inside one UI (a switch, swatches on the real control), the directions are the `answer`s that one live story gives, and pressing one in it is the pick (`design-explore`, A choice inside one UI). One picker per graph.
- **States: the stories in `file`** are the steps or screens the judgement needs, as `path:Story`: the live story they operate, and each state they must see that a press on it does not reach (the server's refusal, an offline machine, the empty list). Every state outside the judgement stays on your own `reading: true` graph.
- **Dials: `dials`** tune the piece: a bounded value the component takes as a prop (`number` with `min`/`max`/`step`, `color`, `select` over named stops, `toggle`), and replay actions (`action`, labelled `Play again`). Bind each state's situation inside its story (its `beforeEach` or a decorator), so the fixture's `$props()` declare only what a dial tunes and the replay count: the Dials face lists every prop the mounted component declares.
- **Motion**: give the live story a `Play again` action, keyed so the piece starts over, and verify the whole arc (out, hold, back) in a browser over CDP (`chrome-devtools` or Playwright), using what they already offer (a screencast, `getAnimations()` sampled through the arc).

A CSS value on an element (a padding, a gap, a corner, a type size) is the person's to set with Tune on the stage.

## Steps

1. **Answer the ask.** Write three values:
   - `does`: `judge` (use a real thing, live, and pin what reads wrong), `pick` (choose between options: a name, a policy, a behaviour, or small changes to a real element shown live), `try` (run a flow and say whether it works), `draw` (draw or mark up).
   - `ask`: one line, second person, the act and its object in their words: "Judge the three row directions, pick one, and pin what reads wrong"; "Try pairing this browser from the QR to the approved state".
   - `title`: a few plain words, sentence case, naming the thing as the person calls it ("Task row directions"). `name` is the slug for tools and URLs.

   A fact only they know, or a one-way door, goes through `ask`, with no artifact; one about a design they have open names it by its link, so it leaves their list while you work on their comments. A choice about how one element of a screen they can already open looks or reads (its words, its colour, its class), or about that screen's whole layout, is `artifact_ask` on that screen's artifact: the question stands on the element in its live preview, lit, and he picks there. It lays itself out from its options; build no page or graph for it. A quick choice whose options are seen (a picture, a diagram, a small design) is a Pick in a block of your reply (`inline-block`). Proof of a change, a plan, or a screen they already picked is said in chat, with no artifact. Done when a stranger reading the ask knows what to do.
2. **Pick the primitive from `does`.**

   | `does` | Build | Skill |
   | --- | --- | --- |
   | judge | The design graph (`kind: "component"`): one live story of the real piece in its context, fed mock data shaped like the product. With no project behind it, on a stack with no stage, or for a throwaway idea: a design folder (`html` or `dir`), marked with `content` for a document, chart or deck. In your reply instead of the panel: `inline: true` and `Preview("<name>")` in a block. | `design-graph`; `design-explore` for directions or a look value; `screen` for a whole screen |
   | pick | A decision page, for a choice work waits on: a name, a policy, a scope, a behaviour, or small changes to real elements, each option a `Preview` of the element live. A design judged whole (a screen, a direction) is `judge`. | `decision-page` |
   | try | A preview of the running app at the flow's first screen: `port` with `serve` (`command`, `cwd`), or `dir` for a built or static app | the project's own run |
   | draw | A canvas (`kind: "canvas"`): a diagram of what is no screen, or an empty one for their sketch | none |

   Which stack has a stage is `design-graph/references/stack.md`. Done when the kind and the skill are named.
3. **Build it with that skill.** Read every screen yourself at each of the graph's widths and in both schemes (`artifact_read` with `state.width` and `state.scheme`) before you open it. Every word on it is the person's: states named as the product talks, and only what is a question or a thing to judge. A page of your own keeps a 24px margin (16px under 480px) and a text column of at most 70ch; the panel is 600px beside the transcript and 390px on a phone.
4. **Open it** with `artifact_create({ kind, name, title, does, ask, … })`; with directions or cards, `pick` too. A graph only you read takes `reading: true`. Read the answer: fix every frame not `drawn`, and every refusal by what it names. Before you show a delegate's graph, read it (`artifact_read` with `state`, and its fixture): it opens on one live story of the piece in its context, its `parts` name the product components the piece ships in, and the fixture answers each event; send back one that does not.
5. **End your turn.** The ask heads the panel until they act; your message is one line on what to look at. Started by another session, yours went unopened to that session, so your report says what of it needs the person and names its directions. Pins arrive by themselves; `comment_read` gives each pin's `file:line` and state. Once every question is answered, their picks reach you; read them with `artifact_read`. Answer a pin that only asks in its thread and leave it open. After a compaction, read `open_items`, act on each answered question, then `question_close` it (`taken` with what they decided, `withdrawn` when it no longer applies). A new round lands on the artifact that stands: `artifact_update` with the new `ask` and `since`, what changed, or `artifact_create` under its `name`, so one screen keeps one artifact.

## Who builds it

Build the live story yourself where your role builds, or brief an effort-type delegate (`medium`; `low` where the components exist and only the story is new). A whole screen designed from its journey is the `screen` skill's. Pins on a design go to the session that drew it.

## Briefing a delegate

Write what the person decides and the outcome they want, in plain words, and let the skills carry the method:

- what the person will judge or choose, and what a good result lets them do;
- the piece, its context (alone, or the surface or screen that holds it), and the task they do in it;
- the states the judgement needs, the choices that become directions, and the values worth a dial;
- the product components it ships in, by name from `design_map`, and the mock data's shape (how many rows, the longest name);
- that it is made of the kit's components (`design_map`), and that a part the kit lacks comes back to you as a question or is added to the kit before it is mounted;
- for a call the server lacks, that the mock stands at the store function the component calls, named in the report;
- what comes back: one design graph handed up unopened, and a report naming anything in it no product component draws.
