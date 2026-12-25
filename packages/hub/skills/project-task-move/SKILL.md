---
name: project-task-move
description: Handle the person's approval of a task in a project, sent to the session that filed it. Use when a CawCo message's context line names this skill.
---

# The person approved a task

The person approved a task you filed, or one whose filer takes no input now: they moved it on out of a stage that waited for them.

1. **Read the task** with `task_read({ id })`: its stage, its result, its comments. Done when you know what they approved.
2. **Carry it out**: post or schedule it with `action_propose`, merge it, move it on or close it with `task_update`. Work past it that nobody asked for is one scope card (Do it / Not now) on a one-card page (the decision-page skill), routed by Decision rules, your pick marked, its why saying what it costs; its task filed with `task_create` in a todo stage with `waits_on: ["<page>#<card>=do"]`. Dispatch holds the task until the card is picked Do it; on a Not now, drop the task with `task_update`, the card as its reason, and do not raise it again unless asked. Done when the task is in its next stage.
