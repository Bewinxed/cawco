/**
 * What CawCo says of a project's mock files (core ui-mocks.ts): what holds a
 * workspace for them, and what a delegate reads when two changes meet.
 */

import { namedAndMore } from "@cawco/providers/names";

const count = (files: number): string =>
  `${files} mock ${files === 1 ? "file" : "files"}`;

/** Files named one a line, for an agent. */
const listed = (files: readonly string[]): string =>
  files.map((file) => `- ${file}`).join("\n");

export const uiMocksWords = {
  /** To whoever judges a workspace's work, after how to read its commits. */
  judged: (from: string, to: string) =>
    `The project's mock files (\`.cawco/ui-mocks\`) are in no commit of the code and git ignores them. They stand in your clone as the work has them; read what it changed of them with \`git diff ${from} ${to}\`.`,
  /** What holds a workspace, among what else it holds ("2 changed files, mock files not on the hub yet: …"). */
  notOnHub: (why: string) => `mock files not on the hub yet: ${why}`,
  /** Why, for a machine whose git cannot merge them. */
  oldGit: (has: string, needs: string) =>
    `this machine's git is ${has}, and saving them takes ${needs} or later. Update git there`,
  /** Why, for a session in no project: the hub has no repository for them. */
  noProject: (files: readonly string[]) =>
    `it is in no project, so the hub has no place for ${namedAndMore(files)}`,
  /** Why, for a stage's clone of a checkout. */
  checkoutLacks: (files: readonly string[]) =>
    `its checkout lacks ${namedAndMore(files)}`,
  /** Why, while nothing answers at the hub. */
  hubAway: "the hub did not answer",
  /** Why, for a push the hub did not take. */
  unpushed: (said: string) => `the hub did not take them: ${said}`,
  /** Why, for a clone git could not read them in. */
  unread: (said: string) => `they could not be read: ${said}`,
  /** To the delegate whose landing met another's. `code`: whether its code landed all the same. */
  conflict: (files: readonly string[], said: string, code: boolean) =>
    `${code ? "Your code is landed. Your mock files are not" : "Not landed"}: these mock files were changed by you and by work that landed since.\n${listed(files)}\n\nEach text file holds both versions between \`<<<<<<< landed\` and \`>>>>>>> yours\`. For one git could not mark (a picture, or a file one side deleted), it says what it left:\n\`\`\`\`\n${said.trim()}\n\`\`\`\`\nKeep what is right in each, then call finish_item again.`,
  /** To a session in a checkout of its own or the person's, once its commit moved. */
  conflictHere: (files: readonly string[]) =>
    `These mock files were changed here and by work that landed since:\n${listed(files)}\n\nEach text file holds both versions between \`<<<<<<< landed\` and \`>>>>>>> yours\`. Keep what is right in each.`,
  /** To the session whose pull request merged, whose mock files met another's on the way. */
  conflictMerged: (url: string, files: readonly string[]) =>
    `${url} is merged. Its mock files are not on the branch: these were changed by work that landed since.\n${listed(files)}\n\nCall finish_item again: the hub puts both versions in your files, for you to keep what is right in each.`,
  /** The report's line on mock files that joined their branch's line. */
  landed: (branch: string) => `Its mock files are on ${branch}.`,
  /** The landing's line for a pull request that merged before its mock files could. */
  merged: (request: string) => `${request} is merged already.`,
  /** The report's line on mock files that wait for their pull request or branch. */
  waits: (branch: string) =>
    `Its mock files are saved, and join ${branch} when this work does.`,
  /** The report's line on mock files their machine could not save. */
  kept: (why: string) =>
    `Its mock files did not land: ${why}. The workspace is held with them.`,
  /** The report's heading over what its mock files changed. */
  changed: "Mock files",
  /** A restart cut a landing between its code and its mock files, and the workspace waits for them. */
  joining: "its code landed and its mock files have not joined it yet",
  /** The log's line on a tree given them. */
  placed: (files: number) => `${count(files)} put in place`,
};

/** What an agent reads of a states file at the wrong one of its two places (agent states-place.ts). */
export const statesPlaceWords = {
  /** `tracked`: whether the project keeps its states files in git. */
  misplaced: (file: string, to: string, tracked: boolean) =>
    `${file} is in the wrong place: ${
      tracked
        ? "this project keeps its states files in git, beside their components"
        : "this project's git holds no states file, so CawCo keeps them in `.cawco/ui-mocks`"
    }. Move it to ${to}, with the helpers only it uses, then call again.`,
  twice: (beside: string, mock: string, keep: string) =>
    `${beside} and ${mock} are one states file in two places. Keep ${keep}, remove the other, then call again.`,
};
