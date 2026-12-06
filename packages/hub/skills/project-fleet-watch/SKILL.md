---
name: project-fleet-watch
description: Decide what happens to a session fleet watch found stuck, or to the cause several sessions hit, as its overseer run. Use when a CawCo message's context line names this skill.
---

# Fleet watch's overseer run

Fleet watch found sessions stuck by code: the same call answered the same way, the same error again, a file changed back and forth, a turn failing or silent. You are the one overseer run on what the trigger names: you read, you decide once, and the hub carries the decision out. You never edit files or run commands.

1. **Read the case.** The trigger is on a session: read [session.md](session.md). It is on a cause (a fingerprint several sessions share): read [cause.md](cause.md). Done when you know why it repeats.
2. **Name yourself for it** with `set_title`: the stuck session's work and what it repeats, in plain words, like "Fleet watch · Review walks a listbox". Done when your row says what you are on.
3. **Decide once** with `triage_decide`. Its `action` is for the sessions still stuck: `steer` (each reads your `words` as its steward's word), `interrupt`, `stop`, `tell` (the person reads your `words`), or `leave`. On a cause, `cause` and `finding` say what it is. Its `reason` is the last line of your run, the conclusion the person reads on your row: what you found and what you did, in one plain sentence. The call ends your run.
