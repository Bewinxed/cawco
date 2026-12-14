// Planted: Svelte's dev stack read outside its one module.
const el = document.createElement("div") as Element & {
  __svelte_meta?: { loc?: unknown };
};
const loc = el.__svelte_meta?.loc;

export { loc };
