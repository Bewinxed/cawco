/**
 * What house/no-tooling-context must refuse (expected.txt), and what it
 * leaves: a context the product reads that only a states file's fixture
 * provides (planted-context-stand.fixture.ts), by a provider, a
 * `createContext` setter or a key; and one the product provides as well
 * (planted-context-reader.ts).
 */
import { createContext, getContext, setContext } from "svelte";

const SEAM = Symbol("planted-seam");
const SHARED = Symbol("planted-shared");

// Reported: only the fixture provides it.
export function provideStandIn(value: string): void {
  setContext(SEAM, value);
}

export const standIn = (): string | undefined => getContext(SEAM);

// Left: the product provides it too.
export const provideShared = (value: string): void => {
  setContext(SHARED, value);
};

export const shared = (): string | undefined => getContext(SHARED);

// Reported: the setter only the fixture calls; its reader is left.
export const [plantedRead, plantedSet] = createContext<string>();

// Reported: a key only the fixture passes to `setContext`.
export const PLANTED_KEY = Symbol("planted-key");

export const plantedKeyed = (): string | undefined => getContext(PLANTED_KEY);
