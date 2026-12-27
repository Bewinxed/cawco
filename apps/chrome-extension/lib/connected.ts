/** The CawCo this browser is connected to: every address its dashboard is reached at, the first the one the person said yes to. All the extension keeps. */
const KEY = "connected";

export const connectedTo = async (): Promise<string[]> => {
  const { [KEY]: kept } = await chrome.storage.local.get(KEY);
  return Array.isArray(kept) ? kept.map(String) : [];
};

export const connect = (addresses: readonly string[]): Promise<void> =>
  chrome.storage.local.set({ [KEY]: [...new Set(addresses)] });

export const disconnect = (): Promise<void> => chrome.storage.local.remove(KEY);
