/**
 * What the extension's window was given goes with it: this worker is woken as the
 * window closes, whoever closed it and whether or not the dashboard is still
 * there. A browser that ended with one open is put right as it next starts.
 */
import { defineBackground } from "wxt/utils/define-background";
import { leaveSites, openNow } from "../lib/site-window";

export default defineBackground(() => {
  chrome.windows.onRemoved.addListener(async (windowId) => {
    if ((await openNow()) === windowId) {
      await leaveSites();
    }
  });
  chrome.runtime.onStartup.addListener(leaveSites);
});
