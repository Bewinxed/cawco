/**
 * The reason a controller is aborted with when its work is let go: one
 * `AbortError`, made once, as the module loads.
 *
 * `abort()` with no reason makes a new `DOMException` where it is called,
 * and an error keeps the frames of the stack it was made on, each frame's
 * function and receiver, until its `stack` is read (V8's ErrorStackData,
 * JavaScriptCore's stack trace). A controller kept past its abort (a store's
 * last read, aborted as the component that owned it went) kept that whole
 * teardown alive through its signal's reason: every pane a phone's swipe
 * group let go was held, its DOM with it, by the next pane's aborted read
 * (phone bench, 2026-12-04: 1,000 nodes and 0.6MB of script heap a swipe,
 * none of it ever collected). This one holds the stack of the module's
 * load. A fetch aborted with it rejects with it, an `AbortError` as ever.
 *
 * scripts/lint/abort-with-reason.grit holds every `abort()` to a reason.
 */
export const LET_GO = new DOMException("Let go.", "AbortError");
