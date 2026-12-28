/**
 * What stands on a site's page while the person's passkey is asked for there:
 * registered for that one site while its window is open (lib/site-window.ts).
 * Before any of the page is read it is told to run and load nothing, whoever
 * answered for the site (its server, or a service worker it left in this
 * browser), and nothing of it shows. `window.stop()` would stop a password
 * manager's own script with it.
 */

import WaitWindow from "@cawco/dashboard/passkey-window/WaitWindow.svelte";
import { mount } from "svelte";
import { defineContentScript } from "wxt/utils/define-content-script";
import "@cawco/dashboard/passkey-window/window.css";
import "./cover.css";
import { followScheme } from "../../lib/scheme";
import { NEW_PASSKEY, NOTHING_RUNS } from "../../lib/site-window";

export default defineContentScript({
  registration: "runtime",
  main() {
    const head = document.createElement("head");
    const policy = document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = NOTHING_RUNS;
    head.append(policy);
    document.documentElement.prepend(head);
    followScheme();
    addEventListener("DOMContentLoaded", () => {
      const body = document.createElement("body");
      body.dataset.cawcoCover = "";
      document.body.replaceWith(body);
      document.title = "CawCo";
      mount(WaitWindow, {
        props: { creates: location.hash === NEW_PASSKEY, site: location.host },
        target: body,
      });
    });
  },
});
