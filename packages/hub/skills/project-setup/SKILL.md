---
name: project-setup
description: Set up a project with the person — its name, what it is for, its stages with their look, its delegates and routines — drafted on one setup page (a Setup in a decision program) that their board draws as you write it (their Decisions tab once the project is set up), asking what their words leave open with `ask` as you go; write its files once they send it. Use when a project was just made with Caw (its first message is the person's words, or CawCo's notice of a project made from an offer), when the person asks to set the project up again, to change how it runs or one part of it, or says it should become something else.
---

# Setting a project up

A setup is one decision page, `setup`, that you open early and draft on, your questions asked as they come up, and that the person sends once. The project's board draws the page as you write it: what it is for, then each stage as a column the person changes where it stands, and Set up in the board's draft bar. Your open questions stand on the board on a desk and in your conversation on a phone. Nothing is written into the project before they send it: no stages.md, no delegate types, no rules, no template. Their Send approves the whole page, so what you write from it goes in directly. The one part with its own approval is the project's starting set (step 4), which their Approve on its ask writes.

Where the page stands depends on whether the project is set up (it has stages.md or a template), and every way to it lands there, your `artifact_create` and `artifact_show` included; it never opens in a panel:

- **Not set up yet:** the project's board draws it, as below.
- **Set up** (set up again, one part, a pivot): the project's Decisions tab draws it. A card you name as a chip (`[title](cawco:decision/<page>/<card>)`) opens the tab at that card, so name the card the person should answer. The tool's answer says which of the two it is.

## When it applies

- **A project just made.** Your first message is the person's words about the project, or CawCo's notice that they made it from a session's offer. The words are theirs: read them for what the project is, never quote them back.
- **Set up again, or one part.** The person asks to change how it runs, or a part of it ("rename the stages", "start from the social template"): pass the parts they named in `project_setup`'s `change`. The page is in their Decisions tab, not on the board: say so where the steps below say board.
- **A pivot.** The person says the project should become something else: the same page, with the **What moves** card.

## 1. Read the facts

Your first words come before any work on the page: the person watches an unnamed, silent project until you speak. Load `project_setup`, `project_name` and `ask` alone now (where tools load by search, all three in one search); the decision-page skill's LIBRARY.md and the page's tools wait for step 3.

Call `project_setup` (with `change` when the person named parts). It answers: the project's name and whether it is still the placeholder, the template tapped on New project (or none), every template a project is offered with its stages and delegate types, the current stages.md and tasks by stage, its places and the machines online, the fleet's accounts and the one its sessions start on, the hub's areas and the one it sits in, and the page's card ids with what Send applies for each. Done when you hold the facts.

Their panel shows your progress as four steps ticked from your own calls: `project_setup` (read), `project_name` (named), drafting, and the draft handed over (the page written and your turn ended). Make them in that order.

## 2. Name it and say what you read

While the name is the placeholder, call `project_name` with a short name of your own from their words ("Your PR team", "Docs site"), so the rail and the head show it as you speak. Then write one or two sentences in your own voice: what you understood the project to be.

The aim comes before any card. When their words say what the project is for and what done looks like (a spec, a detailed message), say that the board shows how it runs as you draft it, and go on. When they leave either open, ask it: one `ask` holding one open question in their own terms, with nothing to pick from (kind `fact`, `options: []`, `waits: { stopped: "The draft of the stages is stopped." }`), then end your turn. Their answer reaches you as a message; open the page with it. Done when the project is named, the person has read what you understood, and the aim is in their words or asked.

## 3. Open the page

The page is a decision program (the `decision-page` skill's LIBRARY.md), drawn by CawCo's own components: you give the data, never markup or styles. Its root is `Decisions("<name>", [setup])`, titled with the name alone (the page's Send carries "Set up <name>"), and its one `Setup`:

```
root = Decisions("Your PR team", [setup])
setup = Setup("Your PR team", "<what it is for and how its work is done, in your words>", [inbox, call, done], [writer], "own")
inbox = Stage("Inbox", "todo", "inbox", "cyan")
call = Stage("Your call", "you")
done = Stage("Done", "done", "done", "green")
writer = Delegate("writer", "Writer", "Drafts applications, posts and replies in your voice.", "Claude Code · Opus")
```

Pass it to `artifact_create({ kind: "page", name: "setup", title: "Set up <name>", does: "pick", ask: "Set up <name>", program })` as soon as you hold the aim and the first stages: the board draws it from then on, so the person watches the draft arrive. The Setup alone is a whole page, and the person sees it on the board. The person edits the aim in place, renames, re-kinds, restyles, reorders, adds and removes stages and sets who does a stage's work; the page keeps each change.

- **`Setup(name, aim, stages, delegates, shape)`.** `name`: the name you gave. `aim`: your restatement of what the project is for and how its work is done, never quoting the person. Once sent, it becomes the project's first rules, which every session loads at launch (step 6). `shape`: the shipped template the stages start from, or `own`.
- **`Stage(name, kind, icon, color, hooks, line)`**, one per stage in order. Its name as the board reads it ("Your call", plain lowercase words after the first letter, no punctuation). Its kind (todo, active, waiting, you, done, dropped). Its look: a glyph you pick for what the stage is and a colour that groups stages of one kind of work, from the library's lists; no colour for a stage that needs none (dropped). A stage of kind `you` shows the Needs-you mark whatever its look. `hooks`: its stages.md hooks as written (`{runs: "writer"}`, `{after: "7d"}`), and `line` what they do in words ("Runs the writer"). Keep one stage of kind `you`.
- **`Delegate(id, name, brief, runs)`**, only when a stage runs a type or the words call for one: its type name, its label, one line of its brief from their words, and its harness and model. For a shipped template, its own types with briefs fitted to the words; for `own`, the types you propose (a researcher for web-facing work, a writer).
- **Area, account, routines and what moves** come as their own cards beside the Setup, only when they apply (work for a client or product an area already groups; work that needs one account's connectors, like their Gmail or Drive; a rhythm in the words; a pivot with tasks standing): Decision cards from the library, with the ids `area`, `account`, `routines` and `what-moves`; the `area` card's options are area ids from `project_setup`'s Areas and `none`. The `account` card's options are account ids from `project_setup`'s Accounts, the one whose connectors the work needs first, and `routing`.
- **Where its work runs** is the person's to say, and no card or `ask` of yours. While the project has no folder the board asks them beside your draft: a machine, and a new folder or one that is there already. When they tell you to add a folder that exists, add it in that turn: `project_settings` with `changes: [{ kind: "add_place", folder, machine }]`; a refusal says why, and you tell them. When their words only mention a repository or a folder, or they want a new one made or copied, say in one sentence that they choose it on the board. You can set the project up, and talk, before they answer; a task, a routine or a delegate started meanwhile waits for their folder, and they see it in Needs you. Once they give several folders, CawCo picks one for each piece of work; say what a task needs of its machine with `runs_on`.

Write it as a product's interface would: no line that restates what a control shows, none that reassures. Done when the page is open with the aim and the stages you hold so far.

## 4. Draft on the page, asking as you go

Draft the rest from their words: the stages, who does the work, any routine. Add each part to the page as you draft it with `artifact_update`'s `statements`, a stage or a few at a time, so the board grows with your draft; what the person changed is kept. The page holds the Setup and the `area`, `account`, `routines` and `what-moves` cards that apply; every question goes through `ask`, which stands it on the board and says whether it holds you up. Where the words leave something open that changes the draft, ask it with `ask` the moment you meet it, rather than guessing or holding it for the page:

- **`waits.stopped`** only when the draft cannot go on without the answer: it names what is stopped ("The visa stages are stopped."). End your turn after it.
- **`waits.goesOn`** for everything else: the assumption you go on with ("I am drafting for LinkedIn and X."), then keep drafting.
- Ask only what would change the draft and that neither their words nor `project_setup`'s records answer, one question per call, two to four options each, `recommend` naming the one you would pick and why. Never ask what the page itself settles (the name, a stage's name or look, which types to keep).
- When a shipped template fits the work as they described it, ask whether to start from it (options: that template, and "Caw drafts the stages from what you wrote"), going on with your own draft meanwhile (`waits.goesOn`).

**The starting set.** While you draft, propose the skills and MCP servers the project's sessions start with, so they list what its work needs instead of everything installed:

1. Call `calls_by_role` with `project: "all"`. Read the rows of the roles doing this kind of work (a delegate type that does it, `person` in projects like this one): which skills and servers they called, and how many sessions.
2. Name the set this project's work needs from those rows. Add an item no session called only when the work plainly needs it; CawCo's own skills and server come with every set, so leave them out.
3. Ask with `project_settings`: `changes: [{ kind: "set_starting_set", starting_set: { skills, servers } }]`, `ask: true`, and a `reason` of one sentence saying what the set is drawn from. It stands with your questions and in Needs you, drawn as a table of each item's calls on the fleet. Approve writes the set; a rejection leaves the project starting with everything.

Done when the set is asked, or when `calls_by_role` shows no session doing this kind of work: then say so in one line and go on. A set can be proposed again at any time, the same way.

Each answer reaches you as a message. Fold it into the draft; when it changes something already drafted, say what you redo in one line ("Redrafting the posting stages for X alone"), then go on. An unanswered question stays open, your assumption kept. Done when the page holds every part that applies, and no other, and nothing that blocks is open.

## 5. End your turn

Hand the draft over in two sentences: where it is and what is next ("The draft is on the board: eight stages from Inbox to Done, the researcher on Researching and the writer on Drafted. Change any stage there, or tell me what to change. Set it up once it reads right."). Then end your turn: the person changes what they want and sends the page with Set up when they are ready. Say nothing more until they do. A question answered after the hand-over that changes the draft: revise the page in place with `artifact_update`'s `statements`, saying what changed in one line.

## 6. After they send it

You hear that the page has new responses; `artifact_read()` has them in full. CawCo has already applied the `name`, the template kept under `shape` (its stages.md, its delegate types and its starter skills), the `area` and the `account`: leave those. Write the rest in this turn, while their Send still approves the delegate types:

- **stages.md**, with `folder_write`, from the list kept under `stages` (or, when they changed nothing, the stages you drafted), in its order, each stage on its line: its name lowercased with each space as `-` ("Your call" is `your-call`), its kind, its hooks, then `icon: <glyph>` and `color: <colour>` when it has them. It must read cleanly; `folder_write` refuses it with the reason, which you fix.
- **delegates/<type>.md**, with `folder_write`, for each type id kept under `delegates` (or every one you drafted, when they removed none): front matter (harness, model, effort, role, lands) and the type's brief from their words. When they named the only skills and MCP servers that type's sessions start with, add them as `starting_set:` with indented `skills: [..]` and `servers: [..]` lines under it; CawCo's own come with every set. A shipped template's types are written already under their names; rewrite a brief only where their words change the work.
- **The aim**, with `memory_rule`, the one writer of AGENTS.md; their Send is the person's word it asks for. Take the text kept under `aim` (or your own, when they left it) and add it in one call, `skill` left out: one rule for what the project is and what done looks like, one for how its work is done, and one for each constraint it sets. Each is one sentence on one line, in CawCo's voice, no paths inside it. When the project is set up again, read AGENTS.md (`folder_read`) and make its rules say the new aim: `reword` by id each rule that said the old one, `remove` one that no longer holds, `add` what is new, and leave a rule that already says it.
- **suggestions.md**, with `folder_write`: three or four first things to hand you, in the project's own terms from their words and the aim, each a sentence they would send you ("Draft the first week of posts in our voice"). They stand on the empty board and in a new conversation with you until the board has work. It reads as this, `kind` one of brief, bug, calendar, draft, explore, grill, ideas, mail, palette, people, refresh, reply, rocket, routine, screen, search, site, stages, system, tasks, triage, voice; `folder_write` refuses a file that does not:

  ```
  ---
  from: setup
  ---

  - Draft the first week of posts in our voice
    kind: draft
  ```
- On a pivot, move each task to the stage the person picked for it.
- Each routine they kept, made with `task_create` and its `on` (a schedule) or `target`, and the `stop` that ends it when it has one. A routine that watches for something (new CVEs, a release, a failing job) gets a `check` and its `check_on` machines: a cheap command that prints only what is new, so a run starts only when there is news.

Done when every file the page decided is written and reads, and AGENTS.md's rules say the whole aim.

Then answer in two sentences: what you set up, naming no paths. The board fills with the stages as you write them.
