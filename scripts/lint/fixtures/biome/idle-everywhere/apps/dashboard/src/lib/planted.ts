// Planted: a bare idle callback, which throws in WebKit.
requestIdleCallback(() => undefined);
window.requestIdleCallback(() => undefined, { timeout: 9 });
