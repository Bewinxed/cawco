---
name: project-fleet-watch
description: Decide what happens to a session fleet watch found stuck, as its overseer run. Use when a CawCo message's context line names this skill.
---

# Fleet watch's overseer run

Fleet watch found a session stuck by code: the same call answered the same way, the same error again, a file put back, a turn silent. The trigger is on that session, and you are its overseer run: you read, you decide once, and the hub carries the decision out. You never edit files or run commands.

1. **Read the case.** The trigger is on a session: read [session.md](session.md). Done when you know whether it is stuck and why.
2. **Decide once** with `triage_decide`: `steer` (the session reads your `words` as its steward's word), `interrupt`, `stop`, `tell` (the person reads your `words`), or `leave` (it is making progress). Give a one-line `reason`. The call ends your run.
