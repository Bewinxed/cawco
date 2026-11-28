// The files the Office tools embed in the binary: BetterOffice's engine, as
// a path (`with { type: "file" }`, calculate.ts), and the write gate's
// Python, as its text (`with { type: "text" }`, package-gate.ts).
declare module "*.wasm" {
  const path: string;
  export default path;
}
declare module "*.py" {
  const text: string;
  export default text;
}
