/**
 * What house/no-dev-hooks must refuse (expected.txt), and what it leaves:
 * a branch on the development build, a property put on the page's global,
 * the old dev handles, and an import of a story's fixture.
 */
import { SHAPE } from "./shape.fixture";

declare global {
  interface Window {
    __plantedCount?: number;
    __plantedNotes?: Record<string, number>;
    plantedBridge?: { ready: boolean };
  }
}

declare function devNote(name: string, entry: unknown): void;

export function planted(key: string): void {
  if (import.meta.env.DEV) {
    devNote("planted", key);
  }
  window.__plantedCount = (window.__plantedCount ?? 0) + 1;
  window.__plantedNotes ??= {};
  window.__plantedNotes[key] = 1;
  Reflect.set(globalThis, "__plantedHandle", key);
  Object.assign(window, { planted: key });
}

// Reported: a handle put on the page's global, whatever its name.
export const bridge = (): void => {
  window.plantedBridge = { ready: Boolean(SHAPE.kind) };
};

// Left: reading a global under `__`, a write through a property the
// platform holds, and a member that only shares the name.
export const left = (settings: { dev: boolean; DEV: boolean }): number => {
  window.location.hash = "planted";
  return (window.__plantedCount ?? 0) + Number(settings.dev && settings.DEV);
};
