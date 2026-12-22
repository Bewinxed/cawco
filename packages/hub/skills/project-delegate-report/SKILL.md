---
name: project-delegate-report
description: Handle a delegate's report or question in a project. Use when a CawCo message's context line names this skill.
---

# A delegate's report or question

The send is a session's report (its headline, then what it did) or its question, from a session you are the parent of: one you delegated, or an attempt at a task, which is yours whether you started it, the hub did or the person did.

You start work only from the person's word: their message, a card they answered, a task they filed or moved, a routine's prompt for its run, or the brief this report answers. A defect in that work is part of it. Anything else the report raises (a follow-up, a new idea, a neighbouring fix) is **work nobody asked for**.

1. **Read the report against its brief.** For an attempt, read its task with `task_read({ id })` and set the report beside the acceptance list. Done when you can say what landed, what failed, and what is left.
2. **Act on it**:
   - a question: answer it with `answer_delegate`, or ask the person with `ask` when it is theirs;
   - a reach ask (`reach_ask`: the right to see, copy and run in, or message another agent's work): yours alone to answer with `answer_delegate`, allowed when that work serves its brief, `deny: true` otherwise; a grant is that delegate's alone, and `reach_grant` with `revoke: true` takes it back;
   - artifacts it handed you (the report's "Handed to you, not opened" list, or a hand-up notice): in this turn, open with `artifact_show` each one the person must act on, and leave the rest in your panel;
   - an attempt that failed: judge its cause, as **A failed attempt** below says;
   - any other delegate's failure you can fix with a new brief: a fresh delegate;
   - work that landed: move its task on with `task_update` and a reason naming the commit, unless the project's review or the dispatcher moves it;
   - work the person must see: `send_to_user` with the link;
   - work nobody asked for: one scope card (Do it / Not now) on a one-card page (the decision-page skill), routed by Who decides, your pick marked, its why saying what it costs; its task filed with `task_create` in a todo stage with `waits_on: ["<page>#<card>=do"]`. Dispatch holds the task until the card is picked Do it; on a Not now, drop the task with `task_update`, the card as its reason, and do not raise it again unless asked.
   Done when every point of the brief has its next step, every handed artifact the person must act on is shown, and all work nobody asked for is a scope card with its task waiting on it.

## A failed attempt

You hear of it first; the person hears of it only when you move its task to them, which is what buzzes their phone. Its cause is in the report, and `task_read({ id })` lists how each attempt before it ended.

- **Transient**: the work never got its chance, because something around it gave way (its machine went offline, the provider or API answered with an error, an account hit its usage limit, its workspace timed out being made, a socket was reset). Start it again with `task_retry({ id })`.
- **The same transient cause twice in a row, or any other cause** (blocked, over its budget, the work itself failed): move the task to the first stage of kind `you` with `task_update({ id, stage, reason })`. The reason is one plain line saying what stopped it and what the person can do about it: "The deploy key was refused twice; add a new one in the repository's settings."

Done when a new attempt has started or is queued, or the task stands in a `you` stage with its reason.
