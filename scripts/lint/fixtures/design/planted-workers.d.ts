/** Vite's worker imports (vite/client), as the deferred-load fixture imports them. */
declare module "*?worker" {
  const Made: new () => Worker;
  export default Made;
}
declare module "*?worker&inline" {
  const Made: new () => Worker;
  export default Made;
}
