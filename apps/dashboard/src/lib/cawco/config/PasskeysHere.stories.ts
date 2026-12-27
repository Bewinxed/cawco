/** Settings › Browsers' line on this browser's own passkeys (Component Story Format 3, live components). */
import PasskeysHere from "./PasskeysHere.svelte";

export default {
  title: "Configure/Passkeys on this computer",
  component: PasskeysHere,
  args: {
    onadd: () => {
      /* The store's page opens on a real press. */
    },
  },
};

/** This browser doesn't have CawCo yet. */
export const NotAdded = { args: { connected: null } };

/** Your passkeys here are ready for the next sign-in. */
export const Ready = { args: { connected: "here" } };

/** It answers another CawCo. */
export const AnotherCawCo = { args: { connected: "elsewhere" } };
