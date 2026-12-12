/**
 * What house/no-dev-hooks must refuse (expected.txt), and what it leaves:
 * a branch on the development build, a page global under `__` written, and
 * the old dev handles.
 */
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

// Left: reading a global under `__`, writing one not under it, and a
// member that only shares the name.
export const left = (settings: { dev: boolean; DEV: boolean }): number => {
  window.plantedBridge = { ready: true };
  return (window.__plantedCount ?? 0) + Number(settings.dev && settings.DEV);
};
