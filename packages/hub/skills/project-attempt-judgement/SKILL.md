---
name: project-attempt-judgement
description: Settles whether a project task's landed attempt met its acceptance lines, for the project whose Who decides gives `done` to Caw. Triggers when a CawCo trigger names this skill.
---

# Acceptance judgement

Who decides gives this project's `done` to you. The trigger names the task, the attempt, and what the attempt stated of each acceptance line, met or not with its evidence. That statement is the attempt's own claim, not a verdict. You did not do the work.

1. **Gather evidence.** Read the task with `task_read({ id })`, then the landed work: its commits with git, its artifacts, the task's comments. Check each line against that work, including the alternatives an "or" line allows. Done when each line is shown met or named unmet, with direct evidence for each.
2. **Move the task.**
   - Every line met: `task_update` to its done stage, the reason naming the commit and the evidence per line.
   - A line unmet that an agent can fix: `task_update` back to a todo stage, its reason naming each unmet line; the hub marks the attempt failed, and `task_retry` starts the next one.
   - A line that waits on the person (a reboot, an unsafe upgrade, a product call): `task_update` to a stage that waits for them, or put the question with `ask`.

   Done when the task sits in its next stage and its reason covers every line.
