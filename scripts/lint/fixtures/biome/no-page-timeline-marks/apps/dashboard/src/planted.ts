// Planted: a mark and a measure on the dashboard's own timeline.
const began = performance.now();
performance.mark("taken");
performance.measure("take", { start: began });
// Allowed: reading the clock.
const now = performance.now();

export { now };
