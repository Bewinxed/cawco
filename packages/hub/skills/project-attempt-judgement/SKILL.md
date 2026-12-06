---
name: project-attempt-judgement
description: Settles acceptance judgement on a project task's landed attempt, either judging criteria left unjudged against the landed work or acting on criteria the automatic acceptance check marked unmet. Triggers when a CawCo trigger names this skill.
---

# Acceptance judgement

The trigger names the task, the attempt and its criteria. The attempt's work is landed; you did not do it. Take the branch the trigger describes.

## When criteria need judgement

The automatic check is off, failed to run, or left criteria unjudged because the diff was truncated or unreadable. The task is still in its stage.

1. **Gather evidence.** Read the task with `task_read({ id })`, then the landed work: commits, diff, artifacts, comments. Done when each unjudged criterion has direct evidence for it or a named gap.
2. **Move the task.** Every criterion met: `task_update` to its done stage, the reason citing the evidence per criterion. Any gap: `task_comment` naming what is missing, then `task_update` back to its todo stage. Done when the task sits in its new stage and the comment or reason covers every criterion.

## When the automatic check marked criteria unmet

The hub has already marked the attempt failed, commented the unmet criteria on the task and returned it to todo.

1. **Verify the verdict.** Check each unmet criterion against the landed work, including the alternatives an "or" criterion allows and evidence outside the diff (artifacts, comments, the running system). Done when each one is confirmed unmet or shown met with evidence.
2. **Act on it.**
   - Confirmed unmet and fixable by an agent: `task_retry`, naming what is missing.
   - Blocked on the person (a reboot, an unsafe upgrade, a product call): move the task to a waiting stage with `task_update`, or put the question to them with `ask`.
   - Actually met: `task_comment` with the evidence per criterion, then `task_update` to its done stage.

   Done when the task is retried, waiting on the person, or done, with every unmet criterion accounted for.
