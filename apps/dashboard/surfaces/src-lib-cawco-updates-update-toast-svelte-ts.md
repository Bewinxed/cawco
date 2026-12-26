---
version: 1
slug: "src-lib-cawco-updates-update-toast-svelte-ts"
primary_target: "src/lib/cawco/updates/update-toast.svelte.ts"
related_targets: []
---

# Update toast

The owner's pick for how an open tab takes a new build (`updates/update-toast.svelte.ts`).

- One toast offers Update now and Update when idle. The default is idle: with nothing chosen, the tab reloads on its own once it is in the background or the person is away.
- A page too old for the hub, which reads and sends nothing more, gets no toast: it reloads by itself two seconds after the last key, press or scroll, and waits only while it holds words a reload would lose (owner, 2026-12-26).
- It names the release and carries its notes, scrolled past a few lines, so what is new is read before the reload (the owner, 2026-12-22). With no release known it says when the page updates by itself instead.
- It stands in the window's bottom right corner, and rises above a composer only where that composer reaches under it (the owner, 2026-12-22).
