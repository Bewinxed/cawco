---
name: project-delegate-report
description: Handle a delegate's report or question, or the report of an attempt nobody named a session for, in a project. Use when a CawCo message's context line names this skill.
---

# A delegate's report or question

The send is a session's report (its headline, then what it did) or its question, from a session you are the parent of (one you delegated), or the report of an attempt at a task that the hub or the person started under the task itself, which comes to the session on that task.

You start work only from the person's word: their message, a card they answered, a task they filed or moved, a routine's prompt for its run, or the brief this report answers. A defect in that work is part of it. Anything else the report raises (a follow-up, a new idea, a neighbouring fix) is **work nobody asked for**.

1. **Read the report against its brief.** The report's `Made:` list is the result: each artifact, the landed commit, and what it made elsewhere (a pull request, an issue, a sent post, a release), each by its `cawco:` link. Judge those against the brief, never its words about them. For an attempt, read its task with `task_read({ id })` and set the result beside the acceptance list. Done when you can say what landed, what failed, and what is left.
2. **Act on it**:
   - a question: answer it with `answer_delegate`, or ask the person with `ask` when it is theirs;
   - a reach ask (`reach_ask`: the right to see, copy and run in, or message another agent's work): yours alone to answer with `answer_delegate`, allowed when that work serves its brief, `deny: true` otherwise; a grant is that delegate's alone, and `reach_grant` with `revoke: true` takes it back;
   - artifacts it handed you (the report's "Handed to you, not opened" list, or a hand-up notice): in this turn, open with `artifact_show` each one the person must act on, and leave the rest in your panel;
   - a failure you can fix with a new brief: `task_retry`, or a fresh delegate;
   - work that landed: move its task on with `task_update` and a reason naming the commit, unless the project's review or the dispatcher moves it;
   - work the person must see: `send_to_user` naming each made thing by its link from `Made:`, which draws it for them;
   - work nobody asked for: one scope card (Do it / Not now) on a one-card page (the decision-page skill), routed by Who decides, your pick marked, its why saying what it costs; its task filed with `task_create` in a todo stage with `waits_on: ["<page>#<card>=do"]`. Dispatch holds the task until the card is picked Do it; on a Not now, drop the task with `task_update`, the card as its reason, and do not raise it again unless asked.
   Done when every point of the brief has its next step, every handed artifact the person must act on is shown, and all work nobody asked for is a scope card with its task waiting on it.
3. A send that says the hub started an attempt carries nothing to do yet: its report comes here when it ends.
