/**
 * What the agent and CawCo's OpenCode plugin (opencode-plugin-module.ts) say
 * to each other of the person's own OpenCode sign-ins, which a workspace's
 * server has a copy of each (stores/opencode-sign-ins.ts).
 *
 * Before each model request of a workspace's session the plugin on its server
 * asks the agent to bring the copy up to date. The agent has the person's own
 * renewed only then and only when it is due: by {@link personSignInsRpc} on
 * the machine's server, whose plugin has OpenCode read that sign-in as it does
 * for a request of its own (`integration.connection.resolve`). OpenCode
 * refreshes one due there under its own lock, with a token request to its
 * provider, and sends nothing for one that is not.
 */

/** What the id of a workspace's copy begins with, the id of the person's own after it. */
export const PERSON_COPY = "cred_cawco_own_";

/** The machine's server asked to read one of the person's sign-ins, by its id, for it to be renewed if it is due. */
export const personSignInsRpc = {
  id: "cawco.person-sign-ins",
  methods: {
    read: {
      input: {
        type: "object",
        properties: { credentialID: { type: "string" } },
        required: ["credentialID"],
      },
      output: { type: "object" },
    },
  },
  events: {},
} as const;
