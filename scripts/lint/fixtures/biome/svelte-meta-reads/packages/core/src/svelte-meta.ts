// Planted: in the one module, a field other than loc and parent.
const el = document.createElement("div") as Element & {
  __svelte_meta?: { loc?: unknown; parent?: unknown; source?: unknown };
};
const source = el.__svelte_meta?.source;
// Allowed there: loc and parent.
const loc = el.__svelte_meta?.loc;
const parent = el.__svelte_meta?.parent;

export { loc, parent, source };
