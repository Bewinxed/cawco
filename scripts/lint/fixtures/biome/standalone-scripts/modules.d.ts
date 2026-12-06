// Core's module as the fixtures name it, mapped to this file by the
// fixtures' project (../tsconfig.json). Biome reads these files; nothing runs
// them.
declare module "@cawco/core/is-record" {
  export const isRecord: (value: unknown) => value is Record<string, unknown>;
}
