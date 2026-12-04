/**
 * The artifact pane's module, loaded where a pane first draws one (the
 * panel beside a conversation, a project's conversation, a task's stage):
 * the design graph, its dials and gestures and the pin canvas come with it,
 * 2.2 MB of source a conversation without an open artifact never runs,
 * which the session page loaded before its first frame. Each place awaits
 * it in its template, so the server draws a pane that stands open in its
 * HTML, and the page keeps that while the module loads.
 */
export const previewPaneModule = () => import("./PreviewPane.svelte");
