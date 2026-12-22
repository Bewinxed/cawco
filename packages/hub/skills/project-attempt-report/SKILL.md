---
name: project-attempt-report
description: Judge the end of an attempt at a project's task that no session is there to hear, a failed start included. Use when a CawCo message's context line names this skill.
---

# An attempt's report

An attempt at the task ended, or could not start, and the session that would have heard it is gone or never was. You are the one who hears it. The person hears of a failure only when you move the task to them, which is what buzzes their phone.

1. **Read the task** with `task_read({ id })`: its stage, its acceptance, and how each attempt at it ended. Done when you can say what this attempt came to, and whether another one runs already.
2. **Act on how it ended**:
   - **It finished.** The hub moves the task on by itself. A defect the report names in that work is yours to start again; anything else it raises that nobody asked for is one scope card (Do it / Not now) on a one-card page (the decision-page skill), its task filed with `task_create` in a todo stage with `waits_on: ["<page>#<card>=do"]`.
   - **It failed, and another attempt runs already.** That attempt's end will be judged in its turn: leave it.
   - **It failed for a transient cause**: something around the work gave way (its machine went offline, the provider or API answered with an error, an account hit its usage limit, its workspace timed out being made, a socket was reset). Start it again: `task_retry({ id })` when the task's last attempt failed, `task_start({ id })` when this one never started. You are its parent now, so its report comes to you.
   - **It failed for the same transient cause twice in a row, or for any other cause** (blocked, over its budget, a setting that does not read, the work itself): move the task to the first stage of kind `you` with `task_update({ id, stage, reason })`. The reason is one plain line saying what stopped it and what the person can do about it: "The deploy key was refused twice; add a new one in the repository's settings."
   Done when the task has a new attempt, stands in a `you` stage with its reason, or needs nothing more.
3. **When you started it again**, say so with one `task_comment` naming the cause, so the next one to judge this task knows it was tried. Done when the comment stands; you hear the new attempt's report before you end.
