---
name: project-review
description: Run a project's session review — read what the person wrote in the project's sessions since the last review, with its rules, lessons, decided pages and board, put proposed rule changes and findings to them on one decision page, and apply what they keep when they send it. Use when a Session review routine's run briefs you, or when the person's sent review page reaches you.
---

# Session review

A review is a **ledger of the person's own words**: what they asked, corrected, repeated and decided across the project's sessions since the last review, held against the rules and the board. It ends in one decision page the person sends; nothing changes before their Send.

The brief names the window (since when) and the sessions they wrote in, each by its link. Partial work is kept: draft the page as you read, so a run stopped midway leaves what it found in Decisions.

## 1. Read

- **The rules**: AGENTS.md and every `lessons/*.md` (`folder_read`), each rule with its id (`L-xxxxxx`).
- **Their words**: `find` with `by: "person"`, the project, `since` the window's start; open a hit with `around` when its neighbours carry what they meant. Their words alone are evidence: an agent's hand-off or report quoted back is not theirs.
- **What they decided**: each `decisions/<page>/log.md` changed in the window.
- **The board**: `task_read`, each page to the last (`cursor`), so a finding never restates a task that exists.

Done when every session in the brief has been read for what the person asked, corrected or decided.

## 2. Find

Two kinds of line, each resting on a quote and the session it came from:

- **Rule changes**: rules that say the same thing merged into one; a rule the person's later words contradict or retire, replaced or removed; a correction they made more than once with no rule behind it, added. A rule a tool can check becomes a finding to build that check, not a rule.
- **Findings**: work they asked for that no task holds; something they did by hand again and again (a routine to ask for); a choice they went back and forth on (a decision page to lay out); a failure that keeps returning. Each is one sentence, its evidence, and the words they would hand Caw to start it.

Done when each line has its quote, its session link, and (for a finding) its words to hand Caw.

## 3. Draft the page

One decision page (the `decision-page` skill), `name: "review"`, `title: "Session review"`, `does: "pick"`, opened as soon as the first line is found and grown with `artifact_update` as you go:

- A **Section "Rules"**: one Decision per change, kind `rules`. Its question states the change and the rule ids it touches; its why holds the quote and the session link. Options: `apply` (recommended, its line the rule's new words), `leave` (the rules stay as they are). Its note: `your wording`.
- A **Section "Findings"**: one Decision per finding, kind `scope`. Its question is the finding's sentence; its why the evidence. Options: `keep` (recommended: it becomes a suggestion where it starts, its line the words to hand Caw), `drop`. Its note: `your wording`.

End your turn once every line is on the page, your work item still open: the person's Send reaches you here. Done when the page holds every line found, each card with its evidence.

## 4. Apply what they send

The page's responses reach you (`artifact_read` with `since`). Then:

- **Rules**: every `apply` card, its words as the person's note reworded them, in **one** `memory_rule` call, its `changes` listing each. A refusal names the change; fix it and call again whole.
- **Findings**: every `keep` card, as the project's suggestions, written to `suggestions.md` with `folder_write`. It replaces the set:

  ```
  ---
  from: review
  ---

  - <the words to hand Caw, as the person's note left them>
    why: <one line of the evidence>
    on: <board, routines or decisions>
    kind: <tasks, routine, bug, … as the work is>
  ```

  `on: routines` for something done by hand that a routine would do, `on: decisions` for a choice to lay out, `board` for the rest.
- A page whose every card is `leave` or `drop` changes nothing.

Close each card you acted on (`question_close`). Done when the rules commit and suggestions.md are written, or nothing was kept; then `task_result` with what changed, and `finish_item`.
