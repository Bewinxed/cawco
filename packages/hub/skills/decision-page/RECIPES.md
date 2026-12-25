# Card recipes

## When a page is HTML

A page is HTML when the person decides by placing or operating something (a point on a map, a sample they drag into shape, a machine and folder from `cawco.pickPlace`). The interview and SKILL.md's "Before you show it" table hold for it too.

1. In a work folder of your own, copy `kit/page.html` to `page.html` and write its cards and widgets to the recipes below. A figure that explains an idea that is no screen (how a sync moves, what a limit does over a day) goes in `mockups/<id>.html`, placed with `{{MK:<id>}}` and written to CONTRACT.md. Without a shell, write `decisions/<name>/page.html` (and its mockups) into the project's folder with `folder_write`.
2. With a shell, check each mockup: `node <this skill>/scripts/preview.mjs <work folder> <mockup-id>` renders it light on a desk and dark at 360px and prints overflow and script errors; `--reduced` shows its still. `scripts/record.mjs` records one as a webm clip. Both load the kit through `scripts/mockup.mjs`.
3. Publish with `artifact_create({ kind: "page", name, title, does: "pick", ask, dir })` (Caw: without `dir`). A page over 512 KiB, a placeholder the kit does not have, a missing mockup, or a page with no `data-cawco-choice` and no named field is refused with the reason. Each distinct image counts once however often it is shown, and Caw's stills come at 56, 160 and 320px (CONTRACT.md, The fragment). Revise by editing `page.html` and calling `artifact_create` again, or `artifact_update` with `html`; picks stay by choice id.

## The card

Every card is one question of the interview (SKILL.md, The card): an `<article class="dp-card" id="<id>">`, its why the writer's advice, "Recommended: <option>. <why>", each option's parts written as sentences that stand without a label, never starting "Gets:", "Costs:" or "Builds:": its first plain `<span>` what picking it gets the person; its `.dp-cost` what it costs them ("Your Approve no longer continues the same call while you watch."); its `.dp-builds` what it means building or changing (the work, never the time to code it); its `.dp-tag` (Recommended, or Current for what stands today) first in the option, over its label. The recommended option also carries `data-recommended` on its `[data-option]`: the hub reads the mark from that attribute and each part into the decided record by its class, never the tag's words. The bridge does the picking: a click on a `[data-option]` inside a `[data-cawco-choice]` stores the pick in the hub and the hub's answer marks it (`data-cawco-picked`, `aria-pressed`); a click on the picked option clears it. The card stays open, its options and its note its only controls: a pick is kept as it is pressed and a note as it is typed (the owner: "The done and continue are useless buttons that break the flow of how this form should work"). The page's one Send is its foot's `[data-dp-send]`. `kit/page.js` keeps the progress, each card's state line and notes in step. Copy is calm, short and sentence case; option labels are what the person gets, not "Option A"; an icon is named in words ("Attach"), never drawn as a stand-in symbol, a check mark (✓), a key symbol (⌘ ⇧ ↵) or an emoji, which the house faces lack; arrows (← →) and dashes they draw.

An HTML card carries no kind, so it is always the person's to pick; a choice with a kind is a program's Decision (SKILL.md, Who decides), and a `look` one gives each option a picture.

## One pick

```html
<article class="dp-card" id="lead">
  <header><h2>Who owns the project?</h2><span class="dp-state" data-dp-state="lead">Not picked</span></header>
  <div class="dp-opts" data-cawco-choice="lead" role="group" aria-label="Who owns the project">
    <button class="dp-opt" type="button" data-option="you"><b>You</b><span>Every brief is in your words.</span><span class="dp-cost">Nothing moves while you are away.</span><span class="dp-builds">Nothing new to build.</span></button>
    <button class="dp-opt" type="button" data-option="caw" data-recommended><span class="dp-tag">Recommended</span><b>Caw, woken by events</b><span>The board moves while you are away.</span><span class="dp-cost">You review its briefs after the fact.</span><span class="dp-builds">Event wake-ups for Caw, with board tools only.</span></button>
  </div>
  <label class="dp-note">Note<textarea id="decision-lead-note" data-dp-note="lead" data-cawco-unkept dir="auto" rows="1" placeholder="Anything to add"></textarea></label>
  <p class="dp-why">Recommended: Caw, woken by events. Caw keeps the board moving while you are away.</p>
</article>
```

A second click on the picked option clears it. The note's field carries `id="decision-<id>-note"` and `data-cawco-unkept`: every field on a page has an id or a name, and the note reaches the session with its card, never as a field kept on its own.

## Several picks

Add `data-cawco-multiple` to the `[data-cawco-choice]` element; each click toggles one option. The state line reads "3 picked".

## How it works

Put a figure last in the card, after the options, the note and the why, so every choice stands in the first screen however tall the figure; two side by side, or `dp-show solo` for one. Each figure explains an idea that is no screen (how a sync moves, what a limit does over a day). A real element is shown live by a program's `Preview` (SKILL.md, The card), and a design judged whole is on the design graph:

```html
<div class="dp-show">
  <figure class="dp-pane"><figcaption>How a sync moves</figcaption>{{MK:sync-flow}}</figure>
  <figure class="dp-pane"><figcaption>What the limit does over a day</figcaption>{{MK:limit-day}}</figure>
</div>
```

`{{MK:<id>}}` is `mockups/<id>.html`, inlined when the hub builds the page ([CONTRACT.md](CONTRACT.md)).

## Dials

For values the person tunes rather than picks (a radius, a colour, a spring), keep `{{DIALS}}` in the page's head and create a panel after the page's own script:

```html
<div id="sample" class="dp-pane">Sample card</div>
<script>
  cawcoDials("Card", { radius: [12, 0, 32], accent: "#e65d46" })
    .subscribe((v) => { document.getElementById("sample").style.borderRadius = v.radius + "px"; });
</script>
```

`cawcoDials(name, config)` draws a panel on the house's dial controls and returns its controller: `values`, `subscribe(listener)` (called at once with the values, then at every turn) and `destroy()`. Its config names each control: a number as `[default, min, max, step?]` or a bare number, a colour as any CSS colour, a boolean, a string; `{ type: "select", options, default }`, `{ type: "action", label }` (its value counts the presses), `{ type: "pad", x: [default, min, max], y: [default, min, max] }` (two numbers, `pad.x` and `pad.y`); an object of controls is a heading over them, its controls by path (`shadow.blur`). A panel stands in the page's `[data-cawco-dials]` element when it has one, else at the page's bottom-right. Values go to the hub under the one id `dials`, each panel's by path (`{ Card: { radius: 16, "shadow.blur": 8 } }`), restored on reload and revision, and reach the agent with the page's Send; `artifact_read` returns them as that entry's `value`. A set value stops at 2,000 characters of JSON, so keep panels small. Leave `{{DIALS}}` out of pages without dials.

## The bridge, from your own script

`window.cawco` is there whenever CawCo shows the page. Every write and Send is the person's own: each call keeps only what the person's press on that control made, within the 5 seconds after it, and refuses anything else, so call these from the handler of the control the person pressed:

- `cawco.choose(id, option | [options] | null)` — the same as clicks: called on a press of an option, inside the element with `data-cawco-choice="<id>"`.
- `cawco.note(id, text)` — the card's note, typed inside that `data-cawco-choice` element.
- `cawco.set(key, value)` — any JSON value under a key of its own, from a control inside an element with `data-cawco-keeps="<key>"` (space-separated for several keys).
- `cawco.typing(id, { note } | { value })` — a note or a value as it is typed, called at every `input` beside the `cawco.note` or `cawco.set` you make once typing rests: it is kept on the person's device meanwhile, so none of it is lost if the page goes. Named form fields need no call.
- `cawco.send(text?, control?)` — the person's Send, from a press on an element with `data-cawco-send`, or on ⌘/Ctrl+Enter: you hear that the page has new responses, and `artifact_read` says your text beside their Send. `control` names what they pressed (`"page-send"` for the page's Send button, `"page-key"` for its ⌘/Ctrl+Enter), so the hub's journal can say it.
- `cawco.on("picks", (picks) => …)` — the stored picks now and after every change, yours included (`artifact_update`'s patches arrive here too): `{ [id]: { options, note, value, pageHash, at } }`. Returns a function that stops listening.
- `cawco.on("refused", (reason) => …)` — why a write of the person's was not kept, in the words of what refused it (a bound, or the hub: a pick from an agent's browser), as each is refused; the next `picks` are the ones kept. Say the reason where the person pressed. Returns a function that stops listening.
- `cawco.pickPlace()` — CawCo asks the person for a machine and a folder on it with its own pickers, stores the pick under `place` as `{ machineId, label, path }` and answers it, or null when they cancel. `label` is the name CawCo shows the machine by: a card names the place as "<label> — <path>".

Each returns a promise that settles when the change is in the page's artifact, which the hub keeps: the page reads and writes the artifact's document itself, so a pick made in the panel, in the page's own tab or by your `artifact_update` patch shows in every open view.

Every form field with a `name` or `id` (`input`, `select`, `textarea`, `[contenteditable]`) is kept too, under that name, with no script: a radio group, checkboxes sharing a name and a select as `options`, anything typed as `value` (written once typing pauses). Text fields sharing a name are each kept apart, under `<name>#<id>`, else `<name>#<label>`, else `<name>#<place>`; selects too. Passwords, files and hidden inputs are not kept. A field keeps what was typed across a reload, and when you re-publish the page with `artifact_update({ id, html })` it morphs in place: keep each field's `name` and the person's answers, focus and scroll stay.

A checkbox or radio you draw yourself, its input hidden, is kept when the person presses what stands for it: the input's `<label>`, a control that names it (`aria-controls` with its id, or `data-cawco-keeps` with its `name`), or a `role="checkbox"`, `"switch"` or `"radio"` element right beside it. From that press your script calls the input's `click()`, once. Radix, Headless UI, react-aria and Bits UI set their hidden input without that click, so keep their value yourself: put the control inside `data-cawco-keeps="<key>"` and call `cawco.set("<key>", value)` from its change handler.

Bounds: ids and options up to 200 characters with no spaces at either end, 50 options per multiple pick, notes up to 2,000 characters, 500 ids per page.
