// Planted: a sheet written in TS that lays shadows off the surface ladder;
// then what house/shadow-in-script-css lets stand.
export const planted = `
  .card { box-shadow: 0 8px 24px var(--lg-drop), 0 0 0 1px var(--edge-ink); }
  .pill { padding: 3px 9px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.14); }
`;
export const plantedString =
  ".label { box-shadow:var(--edge-flat-shadow), var(--edge-float-shadow); }";

export const allowed = `
  .card { box-shadow: var(--edge-flat-shadow), var(--lift-shadow); }
  .menu { box-shadow: var(--edge-flat-shadow), var(--float-shadow); }
  .field { box-shadow: inset 0 0 0 1px var(--color-ui-2); }
  .mark { box-shadow: 0 0 0 var(--cawco-pin-dot-cut) var(--cawco-pin-raised); }
  .veil { filter: blur(2px); padding: 3px 9px 6px; }
`;
